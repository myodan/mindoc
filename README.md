# Mindoc

Mindoc separates personal chats and attachments from a shared company knowledge library. The library supports text PDFs, DOCX, and Markdown. Knowledge chats search one collection at a time, cite versioned passages, and do not fall back to a general answer when evidence is missing. Ask follow-up questions with enough context to stand alone: previous knowledge answers are not sent back to the model.

## Enable company knowledge

1. Use an existing Convex deployment for the app; for self-hosted development, `compose.yaml` runs the backend and dashboard. With the project's Convex and Vite environment configured, run `pnpm install` and `pnpm dev`.
2. Have the first operator create an account and open **Knowledge**. Verify that person's identity separately and get their account ID from the approval screen. From the deployment operator's shell, explicitly select the intended deployment and run `pnpm exec convex run knowledgeAccess:bootstrap '{"userId":"<verified account ID>"}'`. The internal mutation is available only to a deployment operator and refuses to create another initial administrator once one exists.
3. If the company has approved the configured OpenAI or OpenAI-compatible endpoint to receive **retrieved passages, indexed text, and questions**, set `KNOWLEDGE_MODEL_ENABLED=true` on that Convex deployment. Set `OPENAI_API_KEY` there, and optionally `OPENAI_BASE_URL`. The default endpoint is OpenAI; embeddings use `text-embedding-3-small` (1,536 dimensions). Do not use development credentials or enable the flag for unapproved documents. Leaving the flag unset blocks knowledge indexing and generation from sending data to the model. This flag does not govern the existing general chat and its private attachments.
4. Open **Admin** (`/admin`) from the sidebar to manage documents, collections, departments, and users. A restricted collection is visible to approved staff who belong to any selected department or have direct access. An empty restricted policy grants access only to administrators. Direct grants are kept when a collection is switched to all approved staff. In **Users**, open an account's menu to edit its name and department memberships. User search and sorting apply to loaded accounts; use **Load more users** to expand the set. To resolve an indexing failure, correct its cause and retry, or upload a replacement. An optional effective date must be today or earlier (UTC).

A replacement only takes over after indexing succeeds. Citations continue to open the exact version used while it belongs to the same uninterrupted publication. Withdrawing a document blocks retrieval and its dependent saved assistant answers, including access through old citation links. Revocation cannot undo prior downloads, copies, or requests already received by the model provider. Staff approval is independent of Mindoc sign-in; revoking it does not remove the user's personal chats or files.

Uploads are limited to 5 MiB and 160 indexed passages per document. Image-only PDFs need OCR before uploading. A searchable text preview is available for all supported formats, PDF originals can be opened at the cited page, and original DOCX and Markdown files can be downloaded. Private attachments are never added to the shared library automatically. Management shows a bounded recent sample of answer outcomes and latency plus audit events; those records do not include questions, passages, or generated text.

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
