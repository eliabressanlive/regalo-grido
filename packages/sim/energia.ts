/** L'energia si conta in Wh interi; da 1000 in su si legge in kWh con la virgola: 1600 → «1,6 kWh». Si tronca, mai in eccesso: chi legge 1,5 li ha davvero. */
export function energia(wh: number): string {
  if (wh < 1000) return `${wh} Wh`;
  const cent = Math.floor(wh / 10), dec = String(cent % 100).padStart(2, '0').replace(/0+$/, '');
  return `${Math.floor(cent / 100)}${dec && `,${dec}`} kWh`;
}
