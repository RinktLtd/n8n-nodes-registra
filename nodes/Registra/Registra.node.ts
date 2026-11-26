import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError, sleep } from 'n8n-workflow';

const CREDENTIAL = 'registraApi';

/** How often, and for how long, "wait for the result" asks. */
const POLL_MS = 3000;
const POLL_LIMIT_MS = 5 * 60 * 1000;

async function call(
	this: IExecuteFunctions | ILoadOptionsFunctions,
	method: IHttpRequestMethods,
	path: string,
	extra: Partial<IHttpRequestOptions> = {},
): Promise<any> {
	const { baseUrl } = await this.getCredentials(CREDENTIAL);
	const options: IHttpRequestOptions = {
		method,
		url: `${String(baseUrl).replace(/\/+$/, '')}/v1${path}`,
		json: true,
		...extra,
	};

	try {
		return await this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL, options);
	} catch (error) {
		throw new NodeApiError(this.getNode(), error as any);
	}
}

export class Registra implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Registra',
		name: 'registra',
		icon: 'file:registra.svg',
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Extract data from documents with Registra',
		defaults: { name: 'Registra' },
		inputs: ['main'],
		outputs: ['main'],
		credentials: [{ name: CREDENTIAL, required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Extraction', value: 'extraction' },
					{ name: 'Document Type', value: 'documentType' },
				],
				default: 'extraction',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['extraction'] } },
				options: [
					{ name: 'Extract', value: 'create', action: 'Extract data from a document' },
					{ name: 'Get', value: 'get', action: 'Get an extraction' },
					{ name: 'Get Many', value: 'getAll', action: 'Get many extractions' },
					{ name: 'Download Document', value: 'download', action: 'Download the document of an extraction' },
				],
				default: 'create',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['documentType'] } },
				options: [{ name: 'Get Many', value: 'getAll', action: 'Get many document types' }],
				default: 'getAll',
			},

			// Extract
			{
				displayName: 'Input',
				name: 'source',
				type: 'options',
				displayOptions: { show: { resource: ['extraction'], operation: ['create'] } },
				options: [
					{ name: 'Binary File', value: 'binary' },
					{ name: 'File URL', value: 'url' },
				],
				default: 'binary',
			},
			{
				displayName: 'Input Binary Field',
				name: 'binaryPropertyName',
				type: 'string',
				default: 'data',
				required: true,
				displayOptions: { show: { resource: ['extraction'], operation: ['create'], source: ['binary'] } },
				description: 'The binary field holding the document: PDF, PNG, JPEG or TIFF',
			},
			{
				displayName: 'File URL',
				name: 'fileUrl',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'https://example.com/invoice.pdf',
				displayOptions: { show: { resource: ['extraction'], operation: ['create'], source: ['url'] } },
				description: 'A public https address Registra fetches the document from',
			},
			{
				displayName: 'Document Type Name or ID',
				name: 'documentType',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getDocumentTypes' },
				default: '',
				displayOptions: { show: { resource: ['extraction'], operation: ['create'] } },
				description:
					'Leave empty to have the type recognised. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Wait for Result',
				name: 'wait',
				type: 'boolean',
				default: true,
				displayOptions: { show: { resource: ['extraction'], operation: ['create'] } },
				description:
					'Whether to wait until the document is read (up to 5 minutes) and return its data. Off, it returns at once with the extraction ID; the Registra Trigger tells you when it is done.',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { resource: ['extraction'], operation: ['create'] } },
				options: [
					{
						displayName: 'Instructions',
						name: 'instructions',
						type: 'string',
						default: '',
						description: 'Extra guidance for this document, e.g. "the total is on the last page"',
					},
					{
						displayName: 'Country',
						name: 'country',
						type: 'string',
						default: '',
						description: 'ISO 3166-1 alpha-2. Used only when the type is recognised.',
					},
					{
						displayName: 'Language',
						name: 'language',
						type: 'string',
						default: '',
						description: 'ISO 639-1 or "auto". Used only when the type is recognised.',
					},
				],
			},

			// Get, Download
			{
				displayName: 'Extraction ID',
				name: 'extractionId',
				type: 'string',
				default: '',
				required: true,
				displayOptions: { show: { resource: ['extraction'], operation: ['get', 'download'] } },
			},
			{
				displayName: 'Put Output File in Field',
				name: 'binaryOutput',
				type: 'string',
				default: 'data',
				displayOptions: { show: { resource: ['extraction'], operation: ['download'] } },
			},

			// Get Many
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 100 },
				default: 20,
				displayOptions: { show: { resource: ['extraction'], operation: ['getAll'] } },
				description: 'Max number of results to return',
			},
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				displayOptions: { show: { resource: ['extraction'], operation: ['getAll'] } },
				options: [
					{
						displayName: 'Status',
						name: 'status',
						type: 'options',
						options: [
							{ name: 'Completed', value: 'completed' },
							{ name: 'Failed', value: 'failed' },
							{ name: 'Processing', value: 'processing' },
						],
						default: 'completed',
					},
					{
						displayName: 'Started Since',
						name: 'since',
						type: 'dateTime',
						default: '',
					},
				],
			},
		],
	};

	methods = {
		loadOptions: {
			async getDocumentTypes(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const { data } = await call.call(this, 'GET', '/document-types');

				return [
					{ name: 'Recognise Automatically', value: '' },
					...(data as IDataObject[]).map((type) => ({
						name: String(type.name),
						value: String(type.id),
						description: String(type.description ?? ''),
					})),
				];
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returned: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i += 1) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;

				if (resource === 'documentType') {
					const { data } = await call.call(this, 'GET', '/document-types');
					returned.push(...(data as IDataObject[]).map((json) => ({ json, pairedItem: i })));
				} else if (operation === 'create') {
					returned.push({ json: await extract.call(this, i, items[i]), pairedItem: i });
				} else if (operation === 'get') {
					const id = this.getNodeParameter('extractionId', i) as string;
					returned.push({ json: await call.call(this, 'GET', `/extractions/${encodeURIComponent(id)}`), pairedItem: i });
				} else if (operation === 'getAll') {
					const filters = this.getNodeParameter('filters', i) as IDataObject;
					const qs: IDataObject = { limit: this.getNodeParameter('limit', i) };
					if (filters.status) qs.status = filters.status;
					if (filters.since) qs.since = new Date(filters.since as string).toISOString();
					const { data } = await call.call(this, 'GET', '/extractions', { qs });
					returned.push(...(data as IDataObject[]).map((json) => ({ json, pairedItem: i })));
				} else if (operation === 'download') {
					returned.push(await download.call(this, i));
				}
			} catch (error) {
				if (this.continueOnFail()) {
					returned.push({ json: { error: (error as Error).message }, pairedItem: i });
					continue;
				}
				throw error;
			}
		}

		return [returned];
	}
}

async function extract(this: IExecuteFunctions, i: number, item: INodeExecutionData): Promise<IDataObject> {
	const options = this.getNodeParameter('options', i) as IDataObject;
	const documentType = this.getNodeParameter('documentType', i) as string;
	const form = new FormData();

	if (this.getNodeParameter('source', i) === 'url') {
		form.append('file_url', this.getNodeParameter('fileUrl', i) as string);
	} else {
		const field = this.getNodeParameter('binaryPropertyName', i) as string;
		const binary = this.helpers.assertBinaryData(i, field);
		const bytes = await this.helpers.getBinaryDataBuffer(i, field);
		form.append('file', new Blob([bytes], { type: binary.mimeType }), binary.fileName ?? 'document');
	}

	if (documentType) form.append('document_type', documentType);
	for (const key of ['instructions', 'country', 'language']) {
		if (options[key]) form.append(key, String(options[key]));
	}

	const started = await call.call(this, 'POST', '/extractions', { body: form, json: false });
	const extraction = (typeof started === 'string' ? JSON.parse(started) : started) as IDataObject;

	if (!this.getNodeParameter('wait', i)) return extraction;

	const deadline = Date.now() + POLL_LIMIT_MS;
	while (Date.now() < deadline) {
		await sleep(POLL_MS);
		const current = await call.call(this, 'GET', `/extractions/${extraction.id}`);
		if (current.status !== 'processing') return current;
	}

	throw new NodeOperationError(
		this.getNode(),
		`Extraction ${extraction.id} was still being read after 5 minutes. Get it later by its ID, or use the Registra Trigger.`,
		{ itemIndex: i },
	);
}

async function download(this: IExecuteFunctions, i: number): Promise<INodeExecutionData> {
	const id = this.getNodeParameter('extractionId', i) as string;
	const field = this.getNodeParameter('binaryOutput', i) as string;
	const response = await call.call(this, 'GET', `/extractions/${encodeURIComponent(id)}/file`, {
		json: false,
		encoding: 'arraybuffer',
		returnFullResponse: true,
	});
	const disposition = String(response.headers['content-disposition'] ?? '');
	const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
	const name = encoded ? decodeURIComponent(encoded) : `${id}.pdf`;
	const binary = await this.helpers.prepareBinaryData(
		Buffer.from(response.body as ArrayBuffer),
		name,
		response.headers['content-type'] as string,
	);

	return { json: { id, file_name: name }, binary: { [field]: binary }, pairedItem: i };
}
