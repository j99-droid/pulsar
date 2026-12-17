// LRC timestamps are seconds on the audio clock, never estimates from text length.
export function parseLrc(text) {
  const offset = Number(String(text).match(/\[offset:([+-]?\d+)\]/i)?.[1] || 0) / 1000;
  const lines = [];
  for (const row of String(text || '').split(/\r?\n/)) {
    const stamps = [...row.matchAll(/\[(?:(\d+):)?(\d{1,3}):(\d{2}(?:[.,]\d+)?)\]/g)];
    const content = row.replace(/\[[^\]]*\]/g, '').trim();
    for (const match of stamps) {
      const time = Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3].replace(',', '.')) - offset;
      if (Number.isFinite(time) && Number(match[3].replace(',', '.')) < 60) lines.push({ time: Math.max(0, time), text: content });
    }
  }
  return lines.sort((a, b) => a.time - b.time).filter((line, index, all) => !index || line.time !== all[index - 1].time || line.text !== all[index - 1].text);
}

export function lyricIndex(lines, time) {
  let low = 0, high = lines.length - 1, found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (lines[middle].time <= time) { found = middle; low = middle + 1; }
    else high = middle - 1;
  }
  return found;
}
