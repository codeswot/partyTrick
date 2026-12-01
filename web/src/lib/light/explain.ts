import type { LightPart } from './codec'

export function explainPart(part: LightPart): string {
  switch (part.kind) {
    case 'wake':
      return 'Wake-up: a steady on-off beat with no meaning of its own. The camera uses it to find the lamp and learn the tempo.'
    case 'start':
      return 'Start marker: three beats on, one off. Everything after this is the message.'
    case 'length':
      return 'Length: how many letters to expect, written as a six-digit binary number.'
    case 'check':
      return 'Checksum: a number worked out from the whole message. If the receiver works out a different one, a blink was misread and it throws the message away.'
    case 'byte': {
      if (part.bits.length < part.size) return 'A letter still arriving, one blink at a time.'
      const code = part.bits.reduce((n, bit) => n * 2 + bit, 0)
      return `“${part.label}” is stored as the number ${code}. In binary that is ${part.bits.join('')}: eight blinks, on for 1 and off for 0.`
    }
  }
}
