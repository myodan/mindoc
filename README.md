# Mindoc

Mindoc separates personal chats and attachments from a shared company knowledge library. The library supports text PDFs, DOCX, HWP 5.0, and Markdown. The assistant answers directly or calls a public web or company search tool when needed; there is no separate intent-classification request. Turns with attachments do not offer search tools. Company answers use only collections the user can access, cite versioned passages, and never fall back to guesswork. A conversation that uses company knowledge stays scoped and cannot use public web search or private attachments.

Use the **…** menu beside a chat in the sidebar to rename it or permanently delete the conversation. Files in **My files** are not deleted with the chat.

Mindoc uses Vercel [json-render](https://json-render.dev/) to generate interactive UI from a catalog backed by its shadcn components. Try asking for a date form with a confirm button, or a line chart of January: 12, February: 18, March: 15. Charts support one series with up to 30 points. Form submissions update the original reply without creating a chat message.

The catalog generates [inline SpecStream](https://json-render.dev/docs/generation-modes) instructions. The Convex worker applies SDK patches and persists only validated specs. Web and company search use a chart-only catalog. React renders saved specs with the SDK's catalog-bound renderer; form submissions are checked against the saved spec before being stored.

Reply text and validated UI stream during generation. Previews are read-only. Company knowledge previews are visible only while the reader can access every retrieved document version; the final answer still requires valid citations. A grounded answer can include a read-only chart subject to the same access controls as the cited text.

Chat Markdown supports emphasis next to Chinese, Japanese, and Korean punctuation, and renders LaTeX with KaTeX. Use `$$...$$` inline or put the `$$` delimiters on separate lines for display equations. Single `$` signs remain available for currency.

Public web search uses a standalone search query rewritten from the current question. The search step receives no chat history, private attachments, or company documents. The assistant can return a chart for sourced trends or comparisons without an explicit request. The accompanying text and source links remain visible. The configured provider must support the Responses `web_search` tool for web answers with clickable sources.

Use the **Web sources** button below a reply to browse its source links in the side panel. The panel shows page titles when the search provider supplies them and requests site icons by hostname only.

## Deploy on a NAS

1. Copy `.env.example` to `.env` on the NAS and set the two Convex HTTPS URLs. Configure the NAS reverse proxy to route the app hostname to `127.0.0.1:3000`, `CONVEX_CLOUD_ORIGIN` to `127.0.0.1:3210` (enable WebSocket forwarding), and `CONVEX_SITE_ORIGIN` to `127.0.0.1:3211`. The browser and containers must be able to reach the Convex API URL. Keep the dashboard on port `6791` private.
2. Run `docker compose up -d --build backend web`. Start the optional dashboard with `docker compose up -d dashboard`.
3. For a new backend, generate an administrator key with `docker compose exec backend ./generate_admin_key.sh`. In the deployment operator's shell, set `CONVEX_SELF_HOSTED_URL` to the NAS Convex API URL and `CONVEX_SELF_HOSTED_ADMIN_KEY` to that key. From the checkout, run `pnpm install --frozen-lockfile` and `pnpm exec convex deploy`. Compose does not deploy the schema or functions.
4. Set `OPENAI_API_KEY` on the Convex deployment for chat and indexing. Keep credentials out of the web image and version control. Back up the `data` volume, and rebuild `web` if `CONVEX_CLOUD_ORIGIN` changes.

## Enable company knowledge

1. Use an existing Convex deployment for the app; for self-hosted development, start the backend and dashboard with `docker compose up -d backend dashboard`. With the project's Convex and Vite environment configured, run `pnpm install` and `pnpm dev`.
2. Have the first operator create an account and open **Knowledge**. Verify that person's identity separately and get their account ID from the approval screen. From the deployment operator's shell, explicitly select the intended deployment and run `pnpm exec convex run knowledgeAccess:bootstrap '{"userId":"<verified account ID>"}'`. The internal mutation is available only to a deployment operator and refuses to create another initial administrator once one exists.
3. Set `OPENAI_API_KEY` on the Convex deployment, and optionally `OPENAI_BASE_URL`. Knowledge indexing and answers are available when the key is configured. Use only a provider your organization has approved to receive **retrieved passages, indexed text, and questions**. The default endpoint is OpenAI; embeddings use `text-embedding-3-small` (1,536 dimensions).
4. Open **Admin** (`/admin`) from the sidebar to manage documents, collections, departments, and users. A restricted collection is visible to approved staff who belong to any selected department or have direct access. An empty restricted policy grants access only to administrators. Direct grants are kept when a collection is switched to all approved staff. In **Users**, open an account's menu to edit its name and department memberships. User search and sorting apply to loaded accounts; use **Load more users** to expand the set. To resolve an indexing failure, correct its cause and retry, or upload a replacement. An optional effective date must be today or earlier (UTC).

In **Admin → Documents**, type a collection name in the collection picker to filter its options. The selected collection's document table shows the latest file, publication and indexing status, and available actions.

HWP indexing requires the [rhwp v0.9.1 CLI](https://github.com/edwardkim/rhwp/releases/tag/v0.9.1) on the Convex Node action's `PATH`. The self-hosted Compose image includes it; run `docker compose up -d --build backend` to rebuild an existing backend without replacing its data volume. A Convex Cloud deployment does not include this binary. Conversion uses `rhwp export-markdown` locally and indexes the page text and tables, not the images. Encrypted HWP, HWPX, and image-only HWP are not supported; Markdown does not preserve merged table cells.

A replacement only takes over after indexing succeeds. Citations continue to open the exact version used while it belongs to the same uninterrupted publication. Withdrawing a document blocks retrieval and its dependent saved assistant answers, including access through old citation links. Revocation cannot undo prior downloads, copies, or requests already received by the model provider. Staff approval is independent of Mindoc sign-in; revoking it does not remove the user's personal chats or files.

Uploads are limited to 5 MiB and 160 indexed passages per document. Image-only PDFs need OCR before uploading. A searchable text preview is available for all supported formats, PDF originals can be opened at the cited page, and other originals can be downloaded. Private attachments are never added to the shared library automatically. Management shows a bounded recent sample of answer outcomes and latency plus audit events; those records do not include questions, passages, or generated text.

## Interface language

Use the language selector on the sign-in screen or click your username at the bottom of the sidebar and choose **Language**. The app uses the saved `PARAGLIDE_LOCALE` cookie first, then the browser's first supported language preference, and finally Korean if none matches. Language changes reload the current URL without adding a path prefix or changing its query or fragment.

Interface translations live in `messages/en.json` and `messages/ko.json`. Use flat, randomly generated human-readable IDs for new messages (for example, `penguin_purple_shoe`); keep existing IDs stable when copy or placement changes. User-authored content and model answers are not translated by these catalogs.

## Color theme

Use the theme selector at the top of the sign-in screen or workspace. The default follows the system color scheme; Light and Dark override it. The selection is saved in the browser.

## Change your password

Click your username at the bottom of the sidebar and choose **Account → Change password**. Enter your current password and confirm the new one. The current password is verified on the server before the new password is saved.

## Reference uploaded files in chat

In a general chat, type `@` in the prompt and enter part of an uploaded filename. Click a suggestion or select it with the arrow keys and Enter. The mention becomes a removable attachment and is sent with the prompt. Use **Load more files** to look through older uploads.

## File naming

Use camelCase for Convex source and test filenames; Convex deployable modules cannot contain hyphens. Keep existing registered function paths stable because clients and scheduled jobs use them as addresses. Outside `convex/`, use kebab-case for source and test filenames. Preserve suffixes such as `.test.ts`, tool-required names, generated filenames, and conventional names such as `README.md`.

## Frontend structure

Put feature-owned code under `src/features/<feature>/`: UI in `components/`, feature hooks in `hooks/`, and supporting code in `lib/` when those folders are needed. Keep file-based route entry points in `src/routes/` and shared primitives in `src/components/ui/`. Shared hooks and utilities stay in `src/hooks/` and `src/lib/`. Keep Convex modules in `convex/` so function addresses stay stable.

## Targeted checks

```sh
pnpm typecheck
pnpm exec vitest run convex/knowledgeAccess.test.ts convex/knowledgeParser.test.ts convex/knowledgeIntegration.test.ts
```
