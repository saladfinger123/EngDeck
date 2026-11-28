const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER = "abcdefghijkmnpqrstuvwxyz";
const DIGITS = "23456789";
const ALL = UPPER + LOWER + DIGITS;

function randomIndex(max: number): number {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  let val = 0;
  do {
    globalThis.crypto.getRandomValues(buf);
    val = buf[0]!;
  } while (val >= limit);
  return val % max;
}

/** Generates a readable temporary password (min 8 chars) guaranteed to include upper, lower, and digit. */
export function generateTemporaryPassword(length = 12): string {
  const len = Math.max(8, Math.min(64, Math.floor(length)));
  const chars = [
    UPPER[randomIndex(UPPER.length)]!,
    LOWER[randomIndex(LOWER.length)]!,
    DIGITS[randomIndex(DIGITS.length)]!,
  ];
  for (let i = chars.length; i < len; i++) {
    chars.push(ALL[randomIndex(ALL.length)]!);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}

/** Validates an optional `?username=` query parameter before prefilling the login input. */
export function sanitizePrefillUsername(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  return /^[a-zA-Z0-9_.-]{1,64}$/.test(trimmed) ? trimmed : "";
}

/** Builds a `/login` URL that prefills only the username (never puts passwords in URLs). */
export function buildLoginUrl(origin: string, username: string): string {
  const base = origin.trim().replace(/\/+$/, "");
  const cleanUser = username.trim();
  if (!cleanUser) return `${base}/login`;
  return `${base}/login?username=${encodeURIComponent(cleanUser)}`;
}

export function buildInviteMessage(params: {
  displayName: string;
  username: string;
  password?: string | null;
  origin: string;
  locale: string;
  isPasswordReset?: boolean;
}): string {
  const loginUrl = buildLoginUrl(params.origin, params.username);
  const isEn = params.locale.toLowerCase().startsWith("en");
  const hasPassword = Boolean(params.password);

  if (isEn) {
    if (hasPassword) {
      return [
        params.isPasswordReset ? "[EngDeck Sign-In Credentials]" : "[EngDeck Account Invitation]",
        `Hi ${params.displayName}, ${params.isPasswordReset ? "your EngDeck password has been reset:" : "your EngDeck workspace account is ready:"}`,
        `Sign-in URL: ${loginUrl}`,
        `Username: ${params.username}`,
        `${params.isPasswordReset ? "Temporary password" : "Initial password"}: ${params.password}`,
        "Please sign in and update your password under Settings.",
      ].join("\n");
    }
    return [
      "[EngDeck Sign-In Guide]",
      `Hi ${params.displayName}, here is your EngDeck sign-in link:`,
      `Sign-in URL: ${loginUrl}`,
      `Username: ${params.username}`,
    ].join("\n");
  }

  if (hasPassword) {
    return [
      params.isPasswordReset ? "【EngDeck 登录信息】" : "【EngDeck 账号邀请】",
      `${params.displayName} 你好，${params.isPasswordReset ? "已为你重置 EngDeck 登录密码：" : "已为你开通 EngDeck 协作账号："}`,
      `登录地址：${loginUrl}`,
      `登录账号：${params.username}`,
      `${params.isPasswordReset ? "临时密码" : "初始密码"}：${params.password}`,
      "建议首次登录后前往「个人设置」修改密码。",
    ].join("\n");
  }
  return [
    "【EngDeck 登录指引】",
    `${params.displayName} 你好，请使用以下地址与账号登录 EngDeck：`,
    `登录地址：${loginUrl}`,
    `登录账号：${params.username}`,
  ].join("\n");
}
