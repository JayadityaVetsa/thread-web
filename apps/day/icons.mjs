const paths={
 resume:'M6 3h12v18l-6-4-6 4z',
 check:'M4 12l5 5L20 6',
 map:'M4 5l5-2 6 2 5-2v16l-5 2-6-2-5 2z M9 3v16 M15 5v16',
 list:'M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
 plus:'M5 12h14M12 5v14',minus:'M5 12h14',close:'M6 6l12 12M6 18L18 6',
 more:'M5 12h.1M12 12h.1M19 12h.1',
 fit:'M3 9V4h6m6 0h6v5m0 6v5h-6m-6 0H3v-5',
 link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
 note:'M4 3h16v12l-6 6H4zM14 21v-6h6M8 8h8M8 12h4',
 back:'M9 5l-6 6 6 6M3 11h11a6 6 0 0 1 6 6v2',
 upload:'M12 16V3m-6 6 6-6 6 6M4 16v5h16v-5',
 download:'M12 3v13m-6-6 6 6 6-6M4 16v5h16v-5',
 arrow:'M4 12h16m-6-6 6 6-6 6',
 lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3',
 spark:'M10 3Q10 12 2 12Q10 12 10 21Q10 12 18 12Q10 12 10 3M19 2v6M16 5h6',
 page:'M5 3h10l4 4v14H5zM14 3v6h5M9 13h6M9 17h4',
 layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
 moon:'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12',
 tent:'M2 21L14 3M22 21L10 3M2 21h20M9 21l3-6 3 6',
 mountain:'M1 20L9 5l5 9 3-5 6 11zM6 11l3 2 3-2',
 camera:'M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v3M12 20v3M1 12h3M20 12h3M4 4l2 2M18 18l2 2M4 20l2-2M18 6l2-2',
 cup:'M3 8h14v6a7 7 0 0 1-14 0zM17 9h2a3 3 0 1 1 0 6h-2M7 2v2M12 2v2',
 merge:'M5 20v-4q0-4 7-7 7 3 7 7v4M12 9V3m-4 4 4-4 4 4',
 edit:'M4 16L16 4l4 4-12 12H4zM13 7l4 4',
 trash:'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2'
};
export const icon=name=>'<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="'+(name==='more'?4:1.8)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
export function motif(s){
 return [['camera',/photograph|camera/i],['moon',/moon|night/i],['cup',/recipe|cook/i],['tent',/camp/i],['mountain',/trail|hik/i],['sun',/weather|sun/i]].find(([,r])=>r.test(s))?.[0]||'layers';
}
