import * as crypto from 'crypto';
import { sha256Hex } from './sha256';

const nodeSha256 = (text: string) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');

describe('sha256Hex', () => {
	test('vecteurs de référence FIPS 180-4', () => {
		expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
		expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
	});

	test('identique à crypto pour le texte accentué, les emojis et les caractères isolés', () => {
		for (const text of ['Déduplication – “note” été', '日本語のノート', 'note 😀 fin', '�', 'a\nb\r\nc\t']) {
			expect(sha256Hex(text)).toBe(nodeSha256(text));
		}
	});

	test('identique à crypto pour toutes les longueurs autour des limites de bloc', () => {
		for (let length = 0; length <= 260; length++) {
			const text = 'x'.repeat(length);
			expect(sha256Hex(text)).toBe(nodeSha256(text));
		}
	});

	test('identique à crypto pour une longue note', () => {
		const text = 'Lorem ipsum é 😀 '.repeat(50000);
		expect(sha256Hex(text)).toBe(nodeSha256(text));
	});
});
