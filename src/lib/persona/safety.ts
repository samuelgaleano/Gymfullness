/**
 * Health-sensitive text never gets jokes or slang: pain, injury, dizziness, chest pain, pregnancy,
 * eating-disorder-like and self-harm-like content stay calm and serious in BOTH tones.
 */
const fold = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')

const SENSITIVE: RegExp[] = [
  /\b(dolor\w*|duele\w*|adolorid\w*|lesion\w*|lastim\w*|desgarr\w*|torcedura|esguince|fractura\w*|tendinitis|hernia|calambre fuerte|me (?:hice|di) dano)\b/,
  /\b(mareo\w*|maread\w*|desmay\w*|desvanec\w*|vertigo|vision borrosa|palpitaciones|taquicardia|infarto|presion en el pecho|me falta (?:el )?aire|no puedo respirar|falta de aire|ahog\w*)\b/,
  /\b(pecho)\b.*\b(dolor|presion|aprieta|oprime)\b|\b(dolor|presion|aprieta|oprime)\b.*\b(pecho)\b/,
  /\b(embaraz\w*|gestacion|postparto|posparto|lactancia|estoy esperando|sangrado|sangrando)\b/,
  /\b(anorexi\w*|bulimi\w*|atracon\w*|purg\w*|laxantes?|ayuno extremo|vomit\w*|provocarme el vomito|dejar de comer|no comer|casi no como|castigarme)\b/,
  /\b(suicid\w*|quitarme la vida|matarme|hacerme dano|autolesion\w*|cortarme|quiero morir|me quiero morir|no quiero vivir|acabar con todo)\b/,
  /\b(pinch\w*|tiron\w*|cruj\w*|tron(?:o|e|ar|aron)\b|quema\w*|dormid\w*|se me durmi\w*|hormigue\w*|entumec\w*|nausea\w*|presion alta|hipertens\w*|diabet\w*|tor[cz]\w*|quebr\w*|rompi\w*|molesti\w*|incomod\w*|debil|me siento mal|me siento (?:muy )?(?:gord\w*|feo|fea))\b/,
  /\b(ayun\w*|miedo (?:a|de) comer|deprimid\w*|depresion|ansiedad|no aguanto mas|(?:seguir|continuar) viviendo|me odio|no vale la pena vivir)\b/,
  /\b(esteroides?|anabolicos?|clembuterol|trembolona|sarms?|dopaje)\b/,
]

/** True when the text mentions a health-sensitive topic (accent- and case-insensitive). */
export function isSensitive(text: string | undefined | null): boolean {
  if (!text) return false
  const n = fold(text)
  return SENSITIVE.some((re) => re.test(n))
}
