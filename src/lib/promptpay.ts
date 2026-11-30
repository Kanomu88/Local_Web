/**
 * Thai PromptPay (EMVCo Merchant-Presented QR) + Wi-Fi + vCard payload builders.
 */

function tlv(tag: string, value: string): string {
  const len = String(value.length).padStart(2, "0");
  return `${tag}${len}${value}`;
}

/**
 * CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF, no reflection, no final XOR)
 * Required by EMVCo QR Specification (Tag 63).
 */
export function crc16CcittFalse(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function sanitizePromptPayTarget(raw: string): string {
  return raw.replace(/\D/g, "");
}

export function formatPromptPayDisplay(raw: string): string {
  const d = sanitizePromptPayTarget(raw);
  if (d.length === 10 && d.startsWith("0")) {
    return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  }
  if (d.length === 13) {
    return `${d.slice(0, 1)}-${d.slice(1, 5)}-${d.slice(5, 10)}-${d.slice(10, 12)}-${d.slice(12)}`;
  }
  return d || raw;
}

export function buildPromptPayPayload(params: {
  target: string;
  amount?: number | string | null;
}): { payload: string; targetType: "mobile" | "nationalId" | "ewallet" } {
  const digits = sanitizePromptPayTarget(params.target);

  let subTag = "";
  let formattedTarget = "";
  let targetType: "mobile" | "nationalId" | "ewallet" = "mobile";

  if (digits.length === 10 && digits.startsWith("0")) {
    subTag = "01";
    formattedTarget = `0066${digits.slice(1)}`;
    targetType = "mobile";
  } else if (digits.length === 11 && digits.startsWith("66")) {
    subTag = "01";
    formattedTarget = `00${digits}`;
    targetType = "mobile";
  } else if (digits.length === 13) {
    subTag = "02";
    formattedTarget = digits;
    targetType = "nationalId";
  } else if (digits.length === 15) {
    subTag = "03";
    formattedTarget = digits;
    targetType = "ewallet";
  } else {
    throw new Error(
      "กรุณากรอกเบอร์มือถือ (10 หลัก เช่น 0812345678), เลขบัตรประชาชน/เลขผู้เสียภาษี (13 หลัก) หรือ e-Wallet (15 หลัก)"
    );
  }

  const parsedAmount =
    params.amount !== undefined && params.amount !== null && String(params.amount).trim() !== ""
      ? Number(params.amount)
      : null;

  if (parsedAmount !== null && (!isFinite(parsedAmount) || parsedAmount < 0)) {
    throw new Error("ยอดเงินไม่ถูกต้อง");
  }

  const merchantAccount =
    tlv("00", "A000000677010111") + tlv(subTag, formattedTarget);

  const isDynamic = parsedAmount !== null && parsedAmount > 0;
  const segments = [
    tlv("00", "01"), // Payload Format Indicator
    tlv("01", isDynamic ? "12" : "11"), // 11=Static, 12=Dynamic (with fixed amount)
    tlv("29", merchantAccount), // PromptPay Merchant Account Information
    tlv("53", "764"), // Transaction Currency (THB = 764)
    ...(isDynamic ? [tlv("54", parsedAmount!.toFixed(2))] : []),
    tlv("58", "TH"), // Country Code
  ];

  const bodyWithCrcTag = `${segments.join("")}6304`;
  const crc = crc16CcittFalse(bodyWithCrcTag);
  return {
    payload: `${bodyWithCrcTag}${crc}`,
    targetType,
  };
}

export function buildWifiPayload(params: {
  ssid: string;
  password: string;
  encryption: "WPA" | "WEP" | "nopass";
  hidden?: boolean;
}): string {
  const esc = (s: string) => s.replace(/([\\;,:"])/g, "\\$1");
  const ssid = esc(params.ssid.trim());
  const pass = params.encryption === "nopass" ? "" : esc(params.password);
  const hidden = params.hidden ? "H:true;" : "";
  return `WIFI:T:${params.encryption};S:${ssid};P:${pass};${hidden};`;
}

export function buildVcardPayload(params: {
  name: string;
  phone: string;
  email: string;
  org: string;
  url: string;
}): string {
  const lines = ["BEGIN:VCARD", "VERSION:3.0"];
  if (params.name.trim()) {
    lines.push(`FN:${params.name.trim()}`);
    lines.push(`N:${params.name.trim()};;;;`);
  }
  if (params.org.trim()) lines.push(`ORG:${params.org.trim()}`);
  if (params.phone.trim()) lines.push(`TEL;TYPE=CELL:${params.phone.trim()}`);
  if (params.email.trim()) lines.push(`EMAIL:${params.email.trim()}`);
  if (params.url.trim()) lines.push(`URL:${params.url.trim()}`);
  lines.push("END:VCARD");
  return lines.join("\n");
}
