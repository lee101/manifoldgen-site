'use client';
import {useState} from 'react';
import {timeline} from '@/lib/bloodshot';

export default function ExportCut() {
  const [cuts,setCuts]=useState('');
  const [error,setError]=useState('');
  return <details style={{margin:'16px 0',lineHeight:1.6}}>
    <summary style={{cursor:'pointer'}}>Free local edit · Export a Bloodshot timeline</summary>
    <p>Choose a finished MP4 or MOV. No upload. Save cut.json beside that movie, then run <code>bloodshot project validate cut.json</code> with the <a href="https://github.com/anomalyco/bloodshot">open-source CLI</a>.</p>
    <form onSubmit={event=>{
      event.preventDefault(); setError('');
      const movie=new FormData(event.currentTarget).get('movie');
      if (!(movie instanceof File)) return;
      const url=URL.createObjectURL(movie);
      const el=document.createElement('video');
      el.preload='metadata';
      el.onerror=()=>{ URL.revokeObjectURL(url); setError('Cannot read this movie. Try H.264 MP4.'); };
      el.onloadedmetadata=()=>{
        try {
          const doc=timeline(movie.name,el.duration,el.videoWidth,el.videoHeight,cuts);
          const a=document.createElement('a');
          a.href=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:'application/json'}));
          a.download='cut.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),30000);
        } catch(e){setError(String(e));} finally {URL.revokeObjectURL(url);}
      };
      el.src=url;
    }}>
      <input required name="movie" type="file" accept=".mov,.mp4,.m4v" aria-label="Local movie" />
      <label>Cut times in seconds (24 fps) <input value={cuts} onChange={e=>setCuts(e.target.value)} placeholder="5, 10, 15" /></label>
      <button type="submit">Download cut.json</button>
      {error && <p role="alert">{error}</p>}
    </form>
  </details>;
}
