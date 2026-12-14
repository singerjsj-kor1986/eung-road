function limitDigits(digits: string): string {
  if (digits.startsWith('02')) return digits.slice(0, 10);
  if (digits.startsWith('050')) return digits.slice(0, 12);
  if (/^1[568]/.test(digits)) return digits.slice(0, 8);
  if (digits.startsWith('0')) return digits.slice(0, 11);
  return digits.slice(0, 11);
}

/** 숫자만 받아 휴대전화, 지역번호, 대표번호 형식으로 하이픈을 넣습니다. */
export function formatKoreanPhone(digits: string): string {
  const value = limitDigits(digits);
  if (!value) return '';

  if (/^1[568]/.test(value)) {
    if (value.length <= 4) return value;
    return `${value.slice(0, 4)}-${value.slice(4)}`;
  }

  if (value.startsWith('02')) {
    const rest = value.slice(2);
    if (!rest) return value;
    if (value.length <= 9) {
      if (rest.length <= 3) return `02-${rest}`;
      return `02-${rest.slice(0, 3)}-${rest.slice(3)}`;
    }
    if (rest.length <= 4) return `02-${rest}`;
    return `02-${rest.slice(0, 4)}-${rest.slice(4)}`;
  }

  if (value.startsWith('050')) {
    if (value.length <= 4) return value;
    if (value.length <= 8) return `${value.slice(0, 4)}-${value.slice(4)}`;
    return `${value.slice(0, 4)}-${value.slice(4, 8)}-${value.slice(8)}`;
  }

  if (value.startsWith('0')) {
    if (value.length <= 3) return value;
    const head = value.slice(0, 3);
    const rest = value.slice(3);
    if (value.length < 11) {
      if (rest.length <= 3) return `${head}-${rest}`;
      return `${head}-${rest.slice(0, 3)}-${rest.slice(3)}`;
    }
    if (rest.length <= 4) return `${head}-${rest}`;
    return `${head}-${rest.slice(0, 4)}-${rest.slice(4)}`;
  }

  return value;
}

function caretForDigits(formatted: string, digitCount: number): number {
  if (digitCount <= 0) return 0;
  let seen = 0;
  for (let index = 0; index < formatted.length; index += 1) {
    if (/\d/.test(formatted[index] ?? '')) {
      seen += 1;
      if (seen === digitCount) return index + 1;
    }
  }
  return formatted.length;
}

/** 입력값에 하이픈을 넣고, 중간 수정과 하이픈 삭제가 숫자 하나를 지우도록 커서를 계산합니다. */
export function applyPhoneEdit(previous: string, raw: string, cursor: number): { value: string; caret: number } {
  const compact = raw.replace(/[\s-]/g, '');
  let digits = raw.replace(/\D/g, '');
  if (compact.startsWith('+82')) {
    digits = digits.replace(/^82/, '');
    if (digits && !digits.startsWith('0')) digits = `0${digits}`;
  }

  const previousDigits = previous.replace(/\D/g, '');
  let digitCaret = raw.slice(0, Math.max(0, cursor)).replace(/\D/g, '').length;
  if (digits === previousDigits && raw.length < previous.length && digitCaret > 0) {
    const removeAt = digitCaret - 1;
    digits = `${digits.slice(0, removeAt)}${digits.slice(removeAt + 1)}`;
    digitCaret = removeAt;
  }

  digits = limitDigits(digits);
  if (cursor >= raw.length) digitCaret = digits.length;
  else if (digitCaret > digits.length) digitCaret = digits.length;

  const value = formatKoreanPhone(digits);
  return { value, caret: caretForDigits(value, digitCaret) };
}
