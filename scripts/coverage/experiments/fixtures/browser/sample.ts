export function classify(value: number): string {
  if (value > 0) {
    return 'positive'
  }
  return 'non-positive'
}

export const sampleResult = classify(1)
globalThis.__fc03SampleResult = sampleResult
