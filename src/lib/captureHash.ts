/**
 * Empreinte stable d’une capture de paiement (double FNV-1a 32 bits, 64 bits
 * au total). Elle sert d’anti-doublon : une même capture ne peut pas servir
 * deux fois, même si sa référence de transaction a été modifiée ou est absente.
 * L’empreinte est calculée sur l’image encodée (espaces retirés) : le même
 * fichier ou la même capture recadrée par l’application donne la même empreinte.
 */
export function captureHash(value: string): string {
  const input = value.replace(/\s+/g, "");
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ code, 0x85ebca6b) >>> 0;
    b = (b ^ (b >>> 13)) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}
