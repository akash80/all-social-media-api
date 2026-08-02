import { describe, it, expect } from "vitest";
import { cleanPhoneNumber, postToWhatsApp } from "../src/platforms/whatsapp.js";

describe("cleanPhoneNumber", () => {
  it("strips non-digit characters correctly", () => {
    expect(cleanPhoneNumber("+1 (555) 123-4567")).toBe("15551234567");
    expect(cleanPhoneNumber("91-9876543210")).toBe("919876543210");
    expect(cleanPhoneNumber("")).toBe("");
  });
});

describe("postToWhatsApp validation", () => {
  it("throws error when accessToken missing", async () => {
    await expect(
      postToWhatsApp(
        { accessToken: "", phoneNumberId: "123" },
        { content: "Hello", recipientPhoneNumber: "1555" }
      )
    ).rejects.toThrow("WhatsApp accessToken is required");
  });

  it("throws error when phoneNumberId missing", async () => {
    await expect(
      postToWhatsApp(
        { accessToken: "token", phoneNumberId: "" },
        { content: "Hello", recipientPhoneNumber: "1555" }
      )
    ).rejects.toThrow("WhatsApp phoneNumberId is required");
  });

  it("throws error when recipient phone number is missing", async () => {
    await expect(
      postToWhatsApp(
        { accessToken: "token", phoneNumberId: "123" },
        { content: "Hello" }
      )
    ).rejects.toThrow("WhatsApp recipient phone number is required");
  });

  it("throws error when documentUrl missing for document message", async () => {
    await expect(
      postToWhatsApp(
        { accessToken: "token", phoneNumberId: "123", recipientPhoneNumber: "1555" },
        { content: "Hello", messageType: "document" }
      )
    ).rejects.toThrow("WhatsApp document message requires documentUrl");
  });
});
