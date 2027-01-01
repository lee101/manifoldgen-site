export function timeline(name: string, seconds: number, width: number, height: number, cuts: string) {
  if (!/^[^/\\:\x00-\x1f]+\.(mp4|mov|m4v)$/i.test(name)) throw Error('Choose a local MP4 or MOV.');
  const frames = Math.floor(seconds * 24 + 0.0001);
  if (!Number.isSafeInteger(frames) || frames < 1 || !width || !height) throw Error('Invalid media duration or size.');
  const points = [0, ...(cuts.trim() ? cuts.split(',').map(x => Math.round(Number(x.trim()) * 24)) : []), frames];
  if (points.some((v,i) => !Number.isSafeInteger(v) || (i > 0 && v <= points[i-1]))) throw Error('Enter increasing cut times inside the movie, separated by commas.');
  return {version:1,size:[width,height],rate:'24',media:{src1:name},
    clips:points.slice(1).map((end,i) => ({id:'shot'+(i+1),src:'src1',track:0,at:points[i],in:points[i],duration:end-points[i]}))};
}
