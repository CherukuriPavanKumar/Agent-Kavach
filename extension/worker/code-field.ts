// Recognises a field that is clearly for a one-time code. If in doubt it isn't one, and you type the code yourself.

export type FieldWords = {
  type: string; // of the <input>
  autocomplete: string;
  maxLength: number; // -1 if it has none
  words: string[]; // its label, name, ID and placeholder
};

const FOR_CODE = /\b(?:otp|totp|2fa|mfa|one time|verification|authentication|authenticator|two factor|\d digit code|(?:enter|enter the|your|login|sign in) code|passcode)\b|^code$/i;
const FOR_OTHER = /\b(?:promo|promotion|coupon|discount|voucher|gift|post|postal|zip|country|area|sort|card|cvc|cvv|security|invite|referral)\b/i;
const MOST = 8; // digits in a one-time code

/** loginOtp and login_otp are both "login Otp". */
function plain(words: string): string {
  return words.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** How many digits of a one-time code fit in the field. 0 if it isn't clearly for one. */
export function codeRoom({ type, autocomplete, maxLength, words }: FieldWords): number {
  if (!["text", "number", "tel"].includes(type)) return 0;
  const texts = words.map(plain);
  const saysSo = autocomplete.toLowerCase().split(/\s+/).includes("one-time-code");
  const looksSo = maxLength !== -1 && maxLength <= MOST && texts.some((one) => FOR_CODE.test(one)) && !texts.some((one) => FOR_OTHER.test(one));
  if (!saysSo && !looksSo) return 0;
  const room = maxLength === -1 ? MOST : Math.min(maxLength, MOST);
  return room >= 6 ? room : 0; // a box for a single digit can't take a code
}
