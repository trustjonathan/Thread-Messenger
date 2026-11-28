# Needs API / Contract Expansion Requests

This file is a template for downstream builders (UI, PWA, testing teams) to request backend schema changes or new API endpoints. It is also the change log for maintainer-authorized contract edits: every direct change to a path listed below must be recorded here.

## Instructions for Builders

1. **Do NOT edit contract files directly**:
   - `supabase/migrations/*`
   - `src/types/*`
   - `src/lib/api.ts`
   - `src/lib/apiClient.ts`
   - `.env.example`
2. If your feature requires database modifications or new RPC functions, open an issue or record your request in the table below.

## Pending Requests

| ID | Requester | Requested Capability | Motivation | Proposed Types / Schema | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `REQ-AUTH-01` | Lovable (Auth/Chat Scope) | `signInWithGoogle()` and `getCurrentUser()` | Auth flow requires Google OAuth login and fetching session/user profile data to display current username in headers and authenticate chat requests. | `signInWithGoogle(): Promise<ApiResult<void>>`<br/>`getCurrentUser(): Promise<ApiResult<{ id: string; username: string; displayName: string; usernameSet: boolean }>>` | Implemented |
| `REQ-CHAT-01` | Lovable (Auth/Chat Scope) | `getConversation(conversationId: string)` | Direct retrieval of single conversation metadata & other participant info on `/chats/:id` route, eliminating fallback of scanning `listConversations()`. | `getConversation(conversationId: string): Promise<ApiResult<ConversationSummary>>` | Pending |
| `REQ-SETTINGS-01` | Bolt (Settings Scope) | `listBlockedUsers()` | Settings page needs to display the user's block list | `listBlockedUsers(): Promise<ApiResult<Array<{ id: string; username: string; displayName: string }>>>` | Implemented |
| `REQ-SETTINGS-02` | Bolt (Settings Scope) | `updateDisplayName(displayName: string)` | Settings page needs to update display name | `updateDisplayName(displayName: string): Promise<ApiResult<void>>` | Implemented |
| `REQ-CHAT-02` | UI | per-conversation other-member receipts | message status delivered/read | `conversation_members.last_delivered_at` + existing `last_read_at`; `list_conversations()` returns `other_last_delivered_at`/`other_last_read_at`; `mark_delivered(p_conversation_id)`; `conversation_members` added to `supabase_realtime` publication. Receipts are always shown, with no privacy filter. | Implemented |
| `REQ-CHAT-03` | UI | group conversations schema | group chat | `conversations.kind` CHECK allows `'group'`; add `title text`, `created_by uuid`; `conversation_members` add `role text DEFAULT 'member' CHECK (role IN ('admin','member'))`, `removed_at timestamptz`; partial indexes on active membership; RLS helper `is_active_conversation_member()`; active members read/send, removed lose access immediately. | Implemented |
| `REQ-CHAT-04` | UI | group RPCs | create/manage groups | `createGroup`, `addGroupMembers`, `removeGroupMember`, `renameGroup`, `leaveGroup`, `deleteGroup`, `listGroupMembers` RPCs + frontend wrappers in `src/lib/api.ts`. Rate-limited, 20-member cap, creator-only remove/delete. | Implemented |
| `REQ-AI-01` | Maintainer | unrestricted, fast AI | Remove prompt quotas/cooldowns and the artificial pacing delay so replies render as tokens arrive | Removed `get_ai_quota`/`consume_ai_prompt`/`refund_ai_prompt`, `private.ai_usage`, quota payloads and lock UI; Edge Function no longer depends on `SUPABASE_DB_URL` or `npm:postgres`. See `20261128000001_remove_ai_quota.sql`. | Implemented |
| `REQ-CHAT-05` | Maintainer | group send block safety | Original `send_message` checked only one peer; in groups a block could be bypassed | `send_message` now rejects when the caller is blocked with **any** active member and uses `private.is_active_conversation_member`. See `20261128000001_remove_ai_quota.sql`. | Implemented |
| `REQ-TYPES-01` | Maintainer | generated DB type parity | Client casts hid schema/RPC drift | Added `conversations.description`, corrected `add_group_members` return shape (`out_username`/`out_status`), typed settings/invite RPCs in `src/types/database.ts`; removed `as never`/`any` casts in `src/lib/api.ts`. | Implemented |
| `REQ-MSG-01` | Maintainer | read-once / disappearing messages | 1:1 messages the sender can trust vanish after the recipient leaves the chat | `messages.is_read_once boolean NOT NULL DEFAULT false`; `send_message(..., p_is_read_once boolean DEFAULT false)` rejects non-`direct` conversations and conversations without exactly 2 active members; `consume_read_once(p_conversation_id) returns uuid[]` deletes the caller's already-read incoming read-once messages and returns IDs; realtime DELETE removes them on every device. Client calls it on chat switch, tab hide and `pagehide`. See `20261128000002_message_lifecycle.sql`. | Implemented |
| `REQ-MSG-02` | Maintainer | edit sent messages | Correct typos without deleting the conversation trail | `messages.edited_at timestamptz`; `edit_message(p_message_id, p_body) returns public.messages` (sender-only, within 15 minutes, validates 1–2000 chars); realtime UPDATE and an `Edited` label in the UI. Mock API mirrors the window and ownership rules. | Implemented |
| `REQ-MSG-03` | Maintainer | delete sent messages for everyone | Sender-only hard delete, both participants lose the message | `delete_message(p_message_id)` (sender-only, active member required); realtime DELETE event carries id/clientId/conversationId; offline cache entries removed locally. | Implemented |
| `REQ-MSG-04` | Maintainer | three-state delivery/read ticks | Distinguish sent, delivered and read without a per-message receipt table | `conversation_members.last_delivered_at`; `mark_delivered(p_conversation_id)`; conversation-level receipts in `list_conversations()`; `conversation_members` realtime publication; `MessageStatus` renders one gray tick (sent), two gray ticks (delivered) and two colored ticks (read). | Implemented |
| `REQ-MSG-05` | Maintainer | lifecycle subscription handlers | UI must react to edits, deletes and receipts without polling | `subscribeToUserMessages(userId, onMessage, handlers?, client?)` where `handlers` supports `onResync`, `onUpdate`, `onDelete`, `onReceipt`; the legacy `onResync` callback signature is preserved. Mirrored in `api.mock.ts` and guarded by `_mockSurface`. | Implemented |