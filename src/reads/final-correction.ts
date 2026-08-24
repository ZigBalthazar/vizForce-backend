import { ReadRecordDto } from './dto/read-record.dto';

const nonEmpty = (v?: string | null): boolean => !!v && v.trim().length > 0;

/**
 * Collate the m3 + litre zones into a single reading string.
 * NOTE: exact collation format is spec-ambiguous (§10) — default "<m3><sep><litres>".
 * Configurable via READ_COLLATION_SEPARATOR.
 */
export function collateRead(m3?: string | null, litres?: string | null, separator = '.'): string {
  const a = (m3 ?? '').trim();
  const b = (litres ?? '').trim();
  if (!a && !b) return '';
  return b ? `${a}${separator}${b}` : a;
}

export interface DerivedFinal {
  final_correction_read: string;
  final_correction_sn: string;
  final_correction_brand: string;
}

/**
 * final_correction_* derivation (§4.2, with §10 fixes applied):
 *   read  = human_correction_read  if present, else collate(m3, litres)
 *   sn    = human_correction_sn    if present, else ai_serial_number
 *   brand = human_correction_brand if present, else ai_brandname
 */
export function deriveFinal(dto: ReadRecordDto, separator = '.'): DerivedFinal {
  return {
    final_correction_read: nonEmpty(dto.human_correction_read)
      ? dto.human_correction_read!.trim()
      : collateRead(dto.ai_read_m3, dto.ai_read_litres, separator),
    final_correction_sn: nonEmpty(dto.human_correction_sn)
      ? dto.human_correction_sn!.trim()
      : (dto.ai_serial_number ?? '').trim(),
    final_correction_brand: nonEmpty(dto.human_correction_brand)
      ? dto.human_correction_brand!.trim()
      : (dto.ai_brandname ?? '').trim(),
  };
}

/**
 * Reconcile device-sent final_* with backend re-derivation.
 * Keeps the device value when present (device owns the read format), but flags a mismatch
 * for audit when device and backend disagree. Fills empties from derivation.
 */
export function reconcileFinal(
  dto: ReadRecordDto,
  separator = '.',
): DerivedFinal & { final_mismatch: boolean } {
  const derived = deriveFinal(dto, separator);
  const pick = (deviceVal: string | undefined, derivedVal: string) => {
    const dv = (deviceVal ?? '').trim();
    return dv.length > 0 ? dv : derivedVal;
  };
  const final_correction_read = pick(dto.final_correction_read, derived.final_correction_read);
  const final_correction_sn = pick(dto.final_correction_sn, derived.final_correction_sn);
  const final_correction_brand = pick(dto.final_correction_brand, derived.final_correction_brand);

  const mismatch =
    (nonEmpty(dto.final_correction_read) &&
      dto.final_correction_read!.trim() !== derived.final_correction_read) ||
    (nonEmpty(dto.final_correction_sn) &&
      dto.final_correction_sn!.trim() !== derived.final_correction_sn) ||
    (nonEmpty(dto.final_correction_brand) &&
      dto.final_correction_brand!.trim() !== derived.final_correction_brand);

  return { final_correction_read, final_correction_sn, final_correction_brand, final_mismatch: mismatch };
}
