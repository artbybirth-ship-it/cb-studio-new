/**
 * The editor inside the phone app (mobile/, docs/APP_PLAN.md Part A Step 3).
 * The phone app shows the editor in a WebView and keeps projects on the phone. Instead of a server, the editor's /api
 * requests (lib/api.ts) go to the phone app as messages, and the answers come back through window.__cbPhoneReply.
 * On the desktop app and in a browser there is no ReactNativeWebView, so none of this runs.
 */

type FormPart = [name: string, value: string | { name: string; type: string; base64: string }];

export type PhoneRequest = {
  id: number;
  type: "api";
  method: string;
  url: string;
  /** A JSON body as text, or the parts of a FormData body (files as base64). */
  body?: string | { form: FormPart[] };
};

export type PhoneReply = { id: number; status: number; body?: unknown };

export type PhoneMessage = PhoneRequest | { type: "navigate"; to: "home" } | { type: "navigate"; to: "project"; id: string };

type PhoneWindow = Window & {
  ReactNativeWebView?: { postMessage: (message: string) => void };
  __cbPhoneReply?: (reply: PhoneReply) => void;
};

const phoneWindow = () => (typeof window === "undefined" ? null : (window as PhoneWindow));

/** True only inside the phone app's WebView. */
export const isPhoneApp = (): boolean => Boolean(phoneWindow()?.ReactNativeWebView);

export function sendToPhone(message: PhoneMessage) {
  phoneWindow()?.ReactNativeWebView?.postMessage(JSON.stringify(message));
}

const waiting = new Map<number, (reply: PhoneReply) => void>();
let nextId = 1;

function listen() {
  const target = phoneWindow();
  if (!target || target.__cbPhoneReply) return;
  target.__cbPhoneReply = (reply) => {
    const resolve = waiting.get(reply.id);
    waiting.delete(reply.id);
    resolve?.(reply);
  };
}

const blobToBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

async function encodeBody(body: BodyInit | null | undefined): Promise<PhoneRequest["body"]> {
  if (body == null) return undefined;
  if (typeof body === "string") return body;
  if (body instanceof FormData) {
    const form: FormPart[] = [];
    for (const [name, value] of body.entries()) {
      if (typeof value === "string") form.push([name, value]);
      else form.push([name, { name: value.name, type: value.type, base64: await blobToBase64(value) }]);
    }
    return { form };
  }
  throw new Error("This request cannot be sent to the phone app");
}

/** One /api request answered by the phone app (lib/api.ts request()). */
export async function phoneRequest(url: string, init?: RequestInit): Promise<PhoneReply> {
  listen();
  const id = nextId++;
  const message: PhoneRequest = { id, type: "api", method: (init?.method || "GET").toUpperCase(), url, body: await encodeBody(init?.body) };
  const reply = new Promise<PhoneReply>((resolve) => waiting.set(id, resolve));
  sendToPhone(message);
  return reply;
}
