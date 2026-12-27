import { createHmac, timingSafeEqual } from 'crypto';
import type {
	IDataObject,
	IHookFunctions,
	IHttpRequestMethods,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

const CREDENTIAL = 'registraApi';

/** How old a delivery may be: Standard Webhooks' replay window. */
const TOLERANCE_SECONDS = 5 * 60;

async function call(this: IHookFunctions, method: IHttpRequestMethods, path: string, body?: IDataObject) {
	const { baseUrl } = await this.getCredentials(CREDENTIAL);

	try {
		return await this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL, {
			method,
			url: `${String(baseUrl).replace(/\/+$/, '')}/v1${path}`,
			body,
			json: true,
		});
	} catch (error) {
		throw new NodeApiError(this.getNode(), error as any);
	}
}

/** Standard Webhooks: HMAC-SHA256 over "id.timestamp.body", keyed with the
 *  base64 secret after "whsec_"; the header may carry several "v1,<sig>". */
export function signed(secret: string, headers: IDataObject, body: Buffer): boolean {
	const id = String(headers['webhook-id'] ?? '');
	const timestamp = Number(headers['webhook-timestamp']);
	const signatures = String(headers['webhook-signature'] ?? '').split(' ');

	if (!id || !timestamp || Math.abs(Date.now() / 1000 - timestamp) > TOLERANCE_SECONDS) {
		return false;
	}

	const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
	const expected = createHmac('sha256', key)
		.update(Buffer.concat([Buffer.from(`${id}.${timestamp}.`), body]))
		.digest();

	return signatures.some((value) => {
		const [version, signature] = value.split(',');
		const given = Buffer.from(signature ?? '', 'base64');

		return version === 'v1' && given.length === expected.length && timingSafeEqual(given, expected);
	});
}

export class RegistraTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Registra Trigger',
		name: 'registraTrigger',
		icon: 'file:registra.svg',
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when Registra finishes reading a document',
		defaults: { name: 'Registra Trigger' },
		inputs: [],
		outputs: ['main'],
		credentials: [{ name: CREDENTIAL, required: true }],
		webhooks: [{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' }],
		properties: [
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				options: [
					{ name: 'Extraction Completed', value: 'extraction.completed' },
					{ name: 'Extraction Failed', value: 'extraction.failed' },
					{ name: 'Extraction Validated', value: 'extraction.validated' },
					{ name: 'Extraction Rejected', value: 'extraction.rejected' },
					{ name: 'Batch Completed', value: 'batch.completed' },
				],
				default: ['extraction.completed'],
			},
			{
				displayName: 'Include Extracted Data',
				name: 'includeResult',
				type: 'boolean',
				default: true,
				description:
					"Whether each event carries the document's fields and tables, and a verdict's corrected values. Off, it carries the extraction without them; a verdict still carries its decision, reviewer, time, corrected field names and reason.",
			},
			{
				displayName:
					'Registra sends webhooks only to public https addresses: the workflow must be reachable from the internet.',
				name: 'notice',
				type: 'notice',
				default: '',
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const state = this.getWorkflowStaticData('node');

				if (!state.webhookId) return false;

				try {
					await call.call(this, 'GET', `/webhooks/${state.webhookId}`);
					return true;
				} catch {
					delete state.webhookId;
					delete state.secret;
					return false;
				}
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const created = await call.call(this, 'POST', '/webhooks', {
					url: this.getNodeWebhookUrl('default'),
					events: this.getNodeParameter('events') as string[],
					include_result: this.getNodeParameter('includeResult') as boolean,
					description: `n8n: ${this.getWorkflow().name ?? this.getWorkflow().id}`.slice(0, 200),
				});
				const state = this.getWorkflowStaticData('node');
				state.webhookId = created.id;
				state.secret = created.secret;

				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const state = this.getWorkflowStaticData('node');

				if (state.webhookId) {
					try {
						await call.call(this, 'DELETE', `/webhooks/${state.webhookId}`);
					} catch {
						// Already gone in Registra: nothing left to remove.
					}
				}

				delete state.webhookId;
				delete state.secret;

				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const request = this.getRequestObject() as unknown as { rawBody?: Buffer };
		const secret = this.getWorkflowStaticData('node').secret as string | undefined;
		const headers = this.getHeaderData() as IDataObject;
		const body = this.getBodyData() as IDataObject;

		// Fail closed: without the secret or the exact bytes nothing can be
		// verified, and an unverified call must not start the workflow.
		if (!secret || !request.rawBody || !signed(secret, headers, request.rawBody)) {
			const response = this.getResponseObject();
			response.status(401).send('Invalid signature');

			return { noWebhookResponse: true };
		}

		return {
			workflowData: [
				this.helpers.returnJsonArray({
					event: body.type,
					occurred_at: body.timestamp,
					...((body.data as IDataObject) ?? {}),
				}),
			],
		};
	}
}
