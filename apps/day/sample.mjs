// Fictional day. No captures, external thumbnails or live lookups.
export function sample(){
 const events=[];
 let time=new Date(2026,9,17,8,20).getTime();
 function search(q,...titles){
   const id='s'+events.length;
   events.push({id,time,url:'https://www.google.com/search?q='+encodeURIComponent(q)});
   for(const title of titles){
     time+=180000;
     events.push({id:'p'+events.length,linkParentId:id,time,title,url:'https://field'+events.length+'.example.org/guide'});
   }
   time+=3600000;
 }
 search('Joshua Tree camping','Joshua Tree camping near Hidden Valley','Jumbo Rocks campground reservations','Camping under the stars in Joshua Tree');
 search('Milky Way photography','Milky Way photography in Joshua Tree','Night photography with a wide angle lens','Dark skies and the Milky Way');
 search('Milky Way photography','Camera settings for Milky Way photography');
 search('Desert hiking trails','Desert hiking trails near Joshua Tree','Hidden Valley trail guide','Barker Dam desert walk');
 search('Moonrise calendar','Moonrise calendar for October','Moonrise times and dark skies');
 search('Camp stove recipes','Camp stove recipes for two','One pot camping dinners','Packing a desert camping kitchen');
 search('How cold does the desert get at night?');
 return events;
}
