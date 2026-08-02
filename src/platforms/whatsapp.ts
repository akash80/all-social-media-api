import fs from "node:fs";
import path from "node:path";
import type { WhatsAppConfig, WhatsAppMessageType, WhatsAppTemplate } from "../types.js";
import { fetchWithTimeout, throwIfNotOk, parseJson, SocialPostingError } from "../lib/request.js";

const GRAPH_BASE = "https://graph.facebook.com/v25.0";

export interface WhatsAppPostParams {
  /** Message content (text body or media caption). */
  content: string;
  /** Target recipient phone number (with country code, e.g. "15551234567"). */
  recipientPhoneNumber?: string;
  /** Explicit message type ("text" | "image" | "document" | "template"). */
  messageType?: WhatsAppMessageType;
  /** Public image URL for image message. */
  imageUrl?: string;
  /** Public PDF/document URL OR local file path (e.g. "C:\\Users\\Akash\\Downloads\\report.pdf"). */
  documentUrl?: string;
  /** Optional pre-uploaded Meta Media ID. */
  mediaId?: string;
  /** Custom filename for PDF / document attachment (e.g. "Invoice.pdf"). */
  filename?: string;
  /** Approved Meta WhatsApp template parameters for messaging outside active 24h window. */
  template?: WhatsAppTemplate;
}

export interface WhatsAppPostResult {
  postId: string;
  permalink?: string;
}

/**
 * Clean recipient phone number (retain digits only, remove leading + or spaces).
 */
export function cleanPhoneNumber(phone?: string): string {
  if (!phone) return "";
  return phone.replace(/[^\d]/g, "");
}

/**
 * Detect MIME type from file path extension.
 */
export function detectMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".pdf":
      return "application/pdf";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    case ".mp4":
      return "video/mp4";
    case ".3gp":
      return "video/3gpp";
    case ".docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case ".xlsx":
      return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    case ".txt":
      return "text/plain";
    default:
      return "application/octet-stream";
  }
}

/**
 * Upload a local file or buffer to Meta WhatsApp Media Endpoint to get a media_id.
 */
export async function uploadWhatsAppMedia(
  config: WhatsAppConfig,
  fileInput: string | Buffer,
  mimeType?: string,
  filename?: string
): Promise<string> {
  if (!config.accessToken?.trim() || !config.phoneNumberId?.trim()) {
    throw new SocialPostingError("WhatsApp accessToken and phoneNumberId are required for media upload");
  }

  let buffer: Buffer;
  let finalFileName = filename || "file";
  let finalMimeType = mimeType || "application/octet-stream";

  if (typeof fileInput === "string") {
    if (!fs.existsSync(fileInput)) {
      throw new SocialPostingError(`Local media file does not exist: ${fileInput}`);
    }
    buffer = fs.readFileSync(fileInput);
    if (!filename) finalFileName = path.basename(fileInput);
    if (!mimeType) finalMimeType = detectMimeType(fileInput);
  } else {
    buffer = fileInput;
  }

  const formData = new FormData();
  formData.append("messaging_product", "whatsapp");
  formData.append("type", finalMimeType);
  formData.append("file", new Blob([new Uint8Array(buffer)], { type: finalMimeType }), finalFileName);

  const url = `${GRAPH_BASE}/${config.phoneNumberId}/media`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
    },
    body: formData,
  });

  const text = await res.text();
  throwIfNotOk(res, text, "WhatsApp Media Upload");

  const data = parseJson<{ id?: string }>(text, {}, "WhatsApp Media Upload");
  if (!data.id) {
    throw new SocialPostingError("WhatsApp Media Upload did not return media id");
  }

  return data.id;
}

/**
 * Post / send a WhatsApp message using Meta WhatsApp Business Cloud API.
 * Supports text messages, image media, PDF documents (public URL or local file path), and pre-approved templates.
 * @param config - WhatsApp configuration (accessToken, phoneNumberId, default recipient).
 * @param params - Parameters for the WhatsApp message.
 * @returns Object containing the message ID (postId).
 */
export async function postToWhatsApp(
  config: WhatsAppConfig,
  params: WhatsAppPostParams
): Promise<WhatsAppPostResult> {
  if (!config.accessToken?.trim()) {
    throw new SocialPostingError("WhatsApp accessToken is required");
  }
  if (!config.phoneNumberId?.trim()) {
    throw new SocialPostingError("WhatsApp phoneNumberId is required");
  }

  const recipient = cleanPhoneNumber(params.recipientPhoneNumber ?? config.recipientPhoneNumber);
  if (!recipient) {
    throw new SocialPostingError(
      "WhatsApp recipient phone number is required (pass in config.recipientPhoneNumber or params.whatsappRecipientPhoneNumber)"
    );
  }

  const url = `${GRAPH_BASE}/${config.phoneNumberId}/messages`;

  // Determine payload type
  let payloadType: WhatsAppMessageType = params.messageType ?? "text";
  if (!params.messageType) {
    if (params.template?.name) {
      payloadType = "template";
    } else if (params.documentUrl || params.mediaId || params.content.trim().match(/\.pdf$/i)) {
      payloadType = "document";
    } else if (params.imageUrl) {
      payloadType = "image";
    }
  }

  let bodyData: Record<string, unknown>;

  if (payloadType === "template" && params.template?.name) {
    let components = params.template.components;
    if (!components && (params.documentUrl || params.mediaId || params.imageUrl)) {
      const filename = params.filename?.trim() || "document.pdf";
      if (params.mediaId) {
        components = [
          {
            type: "header",
            parameters: [
              {
                type: "document",
                document: { id: params.mediaId, filename },
              },
            ],
          },
        ];
      } else if (params.documentUrl) {
        const isHttp = /^https?:\/\//i.test(params.documentUrl);
        if (!isHttp && fs.existsSync(params.documentUrl)) {
          const uploadedMediaId = await uploadWhatsAppMedia(config, params.documentUrl, "application/pdf", filename);
          components = [
            {
              type: "header",
              parameters: [
                {
                  type: "document",
                  document: { id: uploadedMediaId, filename: params.filename?.trim() || path.basename(params.documentUrl) },
                },
              ],
            },
          ];
        } else {
          components = [
            {
              type: "header",
              parameters: [
                {
                  type: "document",
                  document: { link: params.documentUrl, filename },
                },
              ],
            },
          ];
        }
      } else if (params.imageUrl) {
        const isHttp = /^https?:\/\//i.test(params.imageUrl);
        if (!isHttp && fs.existsSync(params.imageUrl)) {
          const uploadedMediaId = await uploadWhatsAppMedia(config, params.imageUrl, "image/png", "image.png");
          components = [
            {
              type: "header",
              parameters: [
                {
                  type: "image",
                  image: { id: uploadedMediaId },
                },
              ],
            },
          ];
        } else {
          components = [
            {
              type: "header",
              parameters: [
                {
                  type: "image",
                  image: { link: params.imageUrl },
                },
              ],
            },
          ];
        }
      }
    }

    bodyData = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: "template",
      template: {
        name: params.template.name,
        language: { code: params.template.languageCode ?? "en_US" },
        ...(components ? { components } : {}),
      },
    };
  } else if (payloadType === "document") {
    let docMediaObject: Record<string, unknown>;
    const filename = params.filename?.trim() || "document.pdf";

    if (params.mediaId) {
      docMediaObject = {
        id: params.mediaId,
        caption: params.content,
        filename,
      };
    } else {
      const docLink = params.documentUrl ?? params.imageUrl;
      if (!docLink) {
        throw new SocialPostingError("WhatsApp document message requires documentUrl, mediaId, or imageUrl");
      }

      // Check if docLink is a local file path
      const isHttp = /^https?:\/\//i.test(docLink);
      if (!isHttp && fs.existsSync(docLink)) {
        // Upload local file automatically
        const uploadedMediaId = await uploadWhatsAppMedia(config, docLink, "application/pdf", filename);
        docMediaObject = {
          id: uploadedMediaId,
          caption: params.content,
          filename: params.filename?.trim() || path.basename(docLink),
        };
      } else {
        const resolvedFilename =
          params.filename?.trim() ||
          docLink.split("/").pop()?.split("?")[0] ||
          "document.pdf";
        docMediaObject = {
          link: docLink,
          caption: params.content,
          filename: resolvedFilename,
        };
      }
    }

    bodyData = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: "document",
      document: docMediaObject,
    };
  } else if (payloadType === "image") {
    if (!params.imageUrl) {
      throw new SocialPostingError("WhatsApp image message requires imageUrl");
    }

    const isHttp = /^https?:\/\//i.test(params.imageUrl);
    let imageObject: Record<string, unknown>;
    if (!isHttp && fs.existsSync(params.imageUrl)) {
      const uploadedMediaId = await uploadWhatsAppMedia(config, params.imageUrl, "image/png", "image.png");
      imageObject = {
        id: uploadedMediaId,
        caption: params.content,
      };
    } else {
      imageObject = {
        link: params.imageUrl,
        caption: params.content,
      };
    }

    bodyData = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: "image",
      image: imageObject,
    };
  } else {
    // Default text message
    bodyData = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: "text",
      text: {
        body: params.content,
      },
    };
  }

  const res = await fetchWithTimeout(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(bodyData),
  });

  const text = await res.text();
  throwIfNotOk(res, text, "WhatsApp");

  const data = parseJson<{
    messages?: Array<{ id: string }>;
  }>(text, {}, "WhatsApp");

  const messageId = data.messages?.[0]?.id;
  if (!messageId) {
    throw new SocialPostingError("WhatsApp API did not return message id", {
      details: text.slice(0, 200),
    });
  }

  return {
    postId: messageId,
  };
}
