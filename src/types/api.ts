export type ApiErrorCode =
  | 'UNAUTHENTICATED'
  | 'OPERATION_FAILED'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'USERNAME_TAKEN'
  | 'USERNAME_ALREADY_SET'
  | 'USERNAME_RESERVED'
  | 'VALIDATION_ERROR'
  | 'NETWORK_ERROR'
  | 'UNKNOWN_ERROR'
  | 'GROUP_FULL'
  | 'NOT_ALLOWED'
  | 'INVALID_INVITE'
  | 'FORUM_UNAVAILABLE';

export interface ApiError {
  code: ApiErrorCode;
  message: string;
  details?: unknown;
}

export type ApiResult<T> =
  | { data: T; error: null }
  | { data: null; error: ApiError };

export interface UserProfilePreview {
  id: string;
  username: string;
  displayName: string;
  avatarSeed?: string | null;
  avatarAssetId?: string | null;
}

export interface CurrentUser {
  id: string;
  username: string;
  displayName: string;
  usernameSet: boolean;
  avatarSeed?: string | null;
}

export type BlockedUser = UserProfilePreview;

export interface ConversationSummary {
  conversationId: string;
  createdAt: string;
  kind: 'direct' | 'group';
  title: string | null;
  description: string | null;
  createdBy: string | null;
  otherUser: UserProfilePreview | null;
  memberCount: number;
  lastMessage: {
    id: string;
    body: string; // Truncated to 100 characters max
    senderId: string;
    createdAt: string;
  } | null;
  unreadCount: number;
  /** Other member's receipt timestamps, used to derive sent/delivered/read ticks. */
  lastDeliveredAt: string | null;
  lastReadAt: string | null;
}

export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  clientId: string;
  body: string;
  createdAt: string;
  editedAt?: string | null;
  isReadOnce?: boolean;
  /** Optional chat-media asset attached to this message. */
  imageAssetId?: string | null;
  deliveryStatus?: 'queued' | 'failed';
}

export interface GroupMember {
  userId: string;
  username: string;
  displayName: string;
  role: 'admin' | 'member';
  joinedAt: string;
  lastReadAt: string;
  avatarSeed?: string | null;
  avatarAssetId?: string | null;
}

export interface MessageCursor {
  createdAt: string;
  id: string;
}

export interface PaginatedMessages {
  messages: Message[];
  nextCursor: MessageCursor | null;
  hasMore: boolean;
}

export interface AiChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

/** Thread AI is intentionally unrestricted: no quota or cooldown payloads. */
export interface AiChatResponse {
  reply: string;
}

export interface ResolvedInvite {
  username: string;
  displayName: string;
  avatarSeed?: string | null;
  avatarAssetId?: string | null;
}

/** The only forum payload visible to a signed-out caller. */
export interface ForumPreview {
  name: string;
  slug: string;
  description: string;
  memberCount: number;
}

export interface ForumSummary {
  id: string;
  slug: string;
  name: string;
  description: string;
  createdAt: string;
  memberCount: number;
  isMember: boolean;
  canManageBanner: boolean;
  bannerImageAssetId: string | null;
}

export interface ForumCursor {
  createdAt: string;
  id: string;
}

export interface ForumPost {
  id: string;
  forumId: string;
  authorId: string;
  authorDisplayName: string | null;
  authorUsername: string | null;
  authorAvatarSeed: string | null;
  authorAvatarAssetId: string | null;
  imageAssetId: string | null;
  title: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  commentCount: number;
}

export interface ForumComment {
  id: string;
  postId: string;
  authorId: string;
  authorDisplayName: string | null;
  authorUsername: string | null;
  authorAvatarSeed: string | null;
  authorAvatarAssetId: string | null;
  imageAssetId: string | null;
  body: string;
  createdAt: string;
  deletedAt: string | null;
}

export interface ForumReport {
  id: string;
  kind: 'post' | 'comment';
  targetId: string;
  forumId: string;
  textSnapshot: string;
  authorIdSnapshot: string;
  reason: string;
  status: 'open' | 'actioned' | 'dismissed';
  createdAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
}

export interface Paginated<T> {
  items: T[];
  nextCursor: ForumCursor | null;
  hasMore: boolean;
}

export type StorageImageKind = 'avatar' | 'forumImage' | 'chatMedia';

export interface StorageUsage {
  totalBytes: number;
  byBucket: Record<'avatars' | 'forum-images' | 'chat-media', number>;
  limitBytes: number;
  refusalBytes: number;
  imagesEnabled: boolean;
  canAcceptUpload: boolean;
  metadataSource: string;
}

export interface PreparedImageUpload {
  assetId: string;
  bucket: 'avatars' | 'forum-images' | 'chat-media';
  path: string;
}

export interface AuthorizedImagePath {
  id: string;
  bucket: 'avatars' | 'forum-images' | 'chat-media';
  path: string;
  expiresIn: number;
}

export interface SignedImageUrl {
  id: string;
  url: string;
  expiresAt: string;
}

/** An uploaded avatar only when the caller is allowed to see that user. */
export interface VisibleAvatarAsset {
  userId: string;
  assetId: string;
}

export interface ForumBannerImage {
  assetId: string | null;
}

export interface ImageCleanupResult {
  kind: 'image_asset' | 'report_snapshot';
  deletedCount: number;
}

