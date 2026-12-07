import { createHmac } from "node:crypto";

const DigestRange = 1n << 256n;

export function randomIndex(
  random_seed: string,
  domain: string,
  counter: number,
  upper_bound: number
): number {
  if (!Number.isSafeInteger(counter) || counter < 0) {
    throw new Error(`Invalid random counter: ${counter}`);
  }
  if (!Number.isSafeInteger(upper_bound) || upper_bound < 1) {
    throw new Error(`Invalid random upper bound: ${upper_bound}`);
  }

  const bound = BigInt(upper_bound);
  const limit = DigestRange - DigestRange % bound;
  // Use the complete revealed seed string as the key, including debug seeds.
  const key = Buffer.from(random_seed, "utf8");
  for (let attempt = 0; ; attempt += 1) {
    const digest = createHmac("sha256", key)
      .update(`evanopolis:v1:rng:${domain}:${counter}:${attempt}`, "utf8")
      .digest("hex");
    const value = BigInt(`0x${digest}`);
    if (value < limit) {
      return Number(value % bound);
    }
  }
}
