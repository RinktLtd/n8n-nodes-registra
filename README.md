# n8n-nodes-registra

[n8n](https://n8n.io) nodes for [Registra](https://registra.rinkt.com): extract
data from documents, and start workflows when a document has been read.

## Install

In n8n: **Settings → Community nodes → Install**, package `n8n-nodes-registra`.

## Credentials

**Registra API**: an API key from Registra (**API keys**). The base URL stays
`https://cloud.rinkt.com/api` unless you were given another. n8n tests the key
by listing your document types.

## Nodes

### Registra

| Resource | Operation | What it does |
|---|---|---|
| Extraction | Extract | Reads a document, from a binary field or a public https URL. With **Wait for Result** on, it returns the fields and tables, after at most 5 minutes. Off, it returns the extraction ID at once. |
| Extraction | Get | One extraction: its status and, once completed, its data. |
| Extraction | Get Many | The newest extractions, optionally filtered by status and start time. |
| Extraction | Download Document | The original document, as a binary field. |
| Document Type | Get Many | Your document types and their fields. |

Leave **Document Type** empty to have Registra recognise the document.

### Registra Trigger

Starts the workflow on `extraction.completed`, `extraction.failed`,
`extraction.validated`, `extraction.rejected` or `batch.completed`.

- When the workflow is activated, the node subscribes itself to Registra's
  webhooks. When the workflow is deactivated, it unsubscribes.
- **Include Extracted Data** adds the fields and tables to each event.
- `extraction.validated` and `extraction.rejected` are sent when a reviewer
  decides a document; each adds `verdict` (decision, reviewer, decided_at,
  corrected_fields, reason, and `corrections` with Include Extracted Data).
- Every delivery's signature is checked ([Standard Webhooks](https://www.standardwebhooks.com/)).
  A request with a bad signature, or one more than 5 minutes old, is refused.
- Registra only calls public https addresses, so the n8n instance must be
  reachable from the internet. On localhost, use n8n's tunnel or n8n Cloud.

## Develop

```bash
npm install
npm run build   # dist/: load it as a custom extension (~/.n8n/custom)
```
