/**
 * all-social-media-api – Cross-post to Facebook, Instagram, LinkedIn, Threads, and WhatsApp.
 * @author Akash Arora
 * @license MIT
 */

export { SocialPostingClient, type CrossPostProgressCallbacks } from "./client.js";
export { SocialPostingError } from "./lib/request.js";
export type {
  PlatformCode,
  SocialPostingConfig,
  MetaConfig,
  LinkedInConfig,
  ThreadsConfig,
  WhatsAppConfig,
  WhatsAppMessageType,
  WhatsAppTemplate,
  CrossPostParams,
  CrossPostResult,
  PlatformResult,
  UploadImage,
  UploadImageHint,
  ContentAdapter,
  MetaTargeting,
  Comment,
  PostWithComments,
  GetRecentPostsParams,
  GetRecentPostsResult,
  ReplyRequest,
  ReplyResult,
  ReplyToCommentsResult,
  RunMetaAdsParams,
  RunMetaAdsResult,
  DeletePostParams,
  DeletePostResult,
} from "./types.js";
