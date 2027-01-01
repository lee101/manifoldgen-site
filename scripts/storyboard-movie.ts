// bun scripts/storyboard-movie.ts board.png score.wav movie.mp4 [seconds]
// Six equal panels in reading order (3 columns, 2 rows). The score sets the mood.
import { spawnSync } from 'node:child_process';

const [board, score, output, duration = '30'] = process.argv.slice(2);
const seconds = Number(duration);
if (!board || !score || !output || !(seconds >= 6 && seconds <= 60)) {
  throw Error('Expected a 3x2 storyboard, soundtrack, output MP4 and optional 6-60 seconds');
}
const fps = 24;
const frames = Math.round(seconds * fps);
const timing = [0, .125, .265, .39, .54, .805, 1].map(t => Math.round(t * frames));
const transitions = [0, 18, 12, 16, 0, 0];
const graph = ['[0:v]split=6[a0][a1][a2][a3][a4][a5]'];
const moves = [[1,1.13,.56,.32],[1.12,1,.45,.32],[1.15,1,.62,.63],[1,1.18,.55,.57],[1,1.21,.5,.24],[1.16,1,.58,.6]];
let previous = 'v0';
for (const [i,[start,end,x,y]] of moves.entries()) {
  const n = timing[i+1] - timing[i] + transitions[i];
  const zoom = start+'+('+ (end-start) +')*on/'+(n-1);
  graph.push('[a'+i+']crop=iw/3-10:ih/2-10:iw/3*'+(i%3)+'+5:ih/2*'+Math.floor(i/3)+'+5,'+
    'scale=2880:5120:force_original_aspect_ratio=increase:flags=lanczos,crop=2880:5120,setsar=1,format=yuv444p,'+
    "zoompan=z='"+zoom+"':x='(iw-iw/zoom)*"+x+"':y='(ih-ih/zoom)*"+y+"':d="+n+':s=720x1280:fps=24,settb=1/24[v'+i+']');
  if (!i) continue;
  const fade = transitions[i-1];
  const join = fade ? 'xfade=duration='+fade/fps+':offset='+timing[i]/fps : 'concat=n=2:v=1:a=0,settb=1/24';
  graph.push('['+previous+'][v'+i+']'+join+'[j'+i+']');
  previous = 'j'+i;
}
graph.push('[j5]fade=in:d=0.3,fade=out:st='+(seconds-1.2)+':d=1.2,format=yuv420p[v]');
graph.push('[1:a]apad,atrim=duration='+seconds+',afade=t=out:st='+(seconds-1.5)+':d=1.5[a]');
const codec = process.env.NVENC === '1' ? ['h264_nvenc','-preset','p6','-rc','vbr','-cq','17','-b:v','0'] : ['libx264','-crf','17'];
const result = spawnSync('ffmpeg', ['-nostdin','-n','-loglevel','error','-i',board,'-i',score,
  '-filter_complex_threads','3','-filter_complex',graph.join(';'),'-map','[v]','-map','[a]',
  '-c:v',...codec,'-c:a','aac','-b:a','192k','-movflags','+faststart',output], {stdio:'inherit'});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
