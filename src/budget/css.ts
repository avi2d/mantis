export function physicalLines(source: string) {
  let count = source.length && !/[\r\n]$/.test(source) ? 1 : 0;
  for (const _ of source.matchAll(/\r\n|[\r\n]/g)) count++;
  return count;
}
