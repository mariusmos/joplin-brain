// SHA-256 (FIPS 180-4) en JavaScript pur : le module Node `crypto` n'existe pas sur mobile, et
// WebCrypto y est inutilisable ici (asynchrone, absent d'une iframe isolée). Mêmes résultats que
// `crypto.createHash('sha256')`, vérifié par sha256.test.ts.

const K = new Uint32Array(64);
const INITIAL_HASH = new Uint32Array(8);

// Constantes dérivées des racines carrée et cubique des premiers nombres premiers.
(() => {
	let found = 0;
	for (let candidate = 2; found < 64; candidate++) {
		let isPrime = true;
		for (let divisor = 2; divisor * divisor <= candidate; divisor++) {
			if (candidate % divisor === 0) {
				isPrime = false;
				break;
			}
		}
		if (!isPrime) continue;

		if (found < 8) {
			const root = Math.sqrt(candidate);
			INITIAL_HASH[found] = (root - Math.floor(root)) * 0x100000000;
		}
		const root = Math.cbrt(candidate);
		K[found] = (root - Math.floor(root)) * 0x100000000;
		found++;
	}
})();

function rotateRight(value: number, bits: number): number {
	return (value >>> bits) | (value << (32 - bits));
}

/** Empreinte SHA-256 du texte encodé en UTF-8, en hexadécimal minuscule. */
export function sha256Hex(text: string): string {
	const message = new TextEncoder().encode(text);
	// Message + octet 0x80 + remplissage + longueur sur 64 bits, arrondi à un multiple de 64 octets.
	const paddedLength = (((message.length + 8) >>> 6) + 1) * 64;
	const padded = new Uint8Array(paddedLength);
	padded.set(message);
	padded[message.length] = 0x80;

	const view = new DataView(padded.buffer);
	view.setUint32(paddedLength - 8, Math.floor(message.length / 0x20000000));
	view.setUint32(paddedLength - 4, (message.length << 3) >>> 0);

	const hash = INITIAL_HASH.slice();
	const w = new Uint32Array(64);
	for (let offset = 0; offset < paddedLength; offset += 64) {
		for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
		for (let i = 16; i < 64; i++) {
			const s0 = rotateRight(w[i - 15], 7) ^ rotateRight(w[i - 15], 18) ^ (w[i - 15] >>> 3);
			const s1 = rotateRight(w[i - 2], 17) ^ rotateRight(w[i - 2], 19) ^ (w[i - 2] >>> 10);
			w[i] = w[i - 16] + s0 + w[i - 7] + s1;
		}

		let [a, b, c, d, e, f, g, h] = hash;
		for (let i = 0; i < 64; i++) {
			const s1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
			const choice = (e & f) ^ (~e & g);
			const temp1 = (h + s1 + choice + K[i] + w[i]) | 0;
			const s0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
			const majority = (a & b) ^ (a & c) ^ (b & c);
			const temp2 = (s0 + majority) | 0;

			h = g;
			g = f;
			f = e;
			e = (d + temp1) | 0;
			d = c;
			c = b;
			b = a;
			a = (temp1 + temp2) | 0;
		}

		hash[0] += a;
		hash[1] += b;
		hash[2] += c;
		hash[3] += d;
		hash[4] += e;
		hash[5] += f;
		hash[6] += g;
		hash[7] += h;
	}

	return Array.from(hash, (word) => word.toString(16).padStart(8, '0')).join('');
}
