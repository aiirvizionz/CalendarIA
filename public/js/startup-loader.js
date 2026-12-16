/* CalendarIA startup paper loader: SVG-only, no dependencies, no inline script/style. */
(()=>{
'use strict';
const NS='http://www.w3.org/2000/svg', X=21,Y=52,W=106,H=76,DURATION=2150;
const RECT=[[0,0],[W,0],[W,H],[0,H]];
const clamp=v=>Math.min(1,Math.max(0,v));
const smooth=v=>{v=clamp(v);return v*v*(3-2*v);};
const path=points=>points.length>2
 ? 'M'+points.map(p=>(p[0]+X).toFixed(2)+' '+(p[1]+Y).toFixed(2)).join('L')+'Z':'M0 0';
function clip(points,k,less){
 const next=[];
 for(let i=0;i<points.length;i++){
  const a=points[i],b=points[(i+1)%points.length],av=a[0]+a[1]-k,bv=b[0]+b[1]-k;
  const ia=less?av<=0:av>=0,ib=less?bv<=0:bv>=0;
  if(ia)next.push(a);
  if(ia!==ib){const t=av/(av-bv);next.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}
 }
 return next;
}
function crease(k){
 const ps=[];
 for(const [x,y] of [[0,k],[W,k-W],[k,0],[k-H,H]]){
  if(x>=0&&x<=W&&y>=0&&y<=H&&!ps.some(p=>Math.abs(p[0]-x)+Math.abs(p[1]-y)<.001))ps.push([x,y]);
 }
 if(ps.length<2)return 'M0 0';
 const a=ps[0],b=ps[1];
 return 'M'+(a[0]+X).toFixed(2)+' '+(a[1]+Y).toFixed(2)+
  ' Q'+((a[0]+b[0])/2+X+.72).toFixed(2)+' '+((a[1]+b[1])/2+Y-.72).toFixed(2)+
  ' '+(b[0]+X).toFixed(2)+' '+(b[1]+Y).toFixed(2);
}
function markup(id){
 const paper='cia-start-paper-'+id,reveal='cia-start-reveal-'+id,fold='cia-start-fold-'+id,grad='cia-start-grad-'+id;
 return '<svg viewBox="0 0 148 162" aria-hidden="true" focusable="false">'+
  '<defs>'+
  '<clipPath id="'+paper+'"><rect x="21" y="52" width="106" height="76"/></clipPath>'+
  '<clipPath id="'+reveal+'"><path data-cia="reveal" d="M21 52H127V128H21Z"/></clipPath>'+
  '<clipPath id="'+fold+'"><path data-cia="fold-mask" d="M0 0"/></clipPath>'+
  '<linearGradient class="cia-loader__grad" id="'+grad+'" x1="0" y1="0" x2="1" y2="1">'+
  '<stop offset="0"/><stop offset=".49"/><stop offset="1"/></linearGradient></defs>'+
  '<rect class="cia-loader__under" x="19" y="29" width="110" height="108" rx="13"/>'+
  '<g clip-path="url(#'+paper+')">'+
  '<g data-cia="under-dots"></g><g clip-path="url(#'+reveal+')">'+
  '<rect class="cia-loader__page" x="21" y="52" width="106" height="76"/><g data-cia="front-dots"></g></g>'+
  '<path class="cia-loader__fold-crease" data-cia="crease"/>'+
  '<path class="cia-loader__fold-highlight" data-cia="highlight"/></g>'+
  '<g class="cia-loader__fold" data-cia="fly">'+
  '<path class="cia-loader__fold-face" data-cia="fold-face" fill="url(#'+grad+')"/>'+
  '<g clip-path="url(#'+fold+')" data-cia="reflected-dots"></g>'+
  '<path class="cia-loader__fold-edge" data-cia="edge"/></g>'+
  '<path class="cia-loader__outline" d="M129 52v72a13 13 0 0 1-13 13H32a13 13 0 0 1-13-13V42a13 13 0 0 1 13-13h84a13 13 0 0 1 13 13v10"/>'+
  '<path class="cia-loader__divider" d="M19 52H129"/>'+
  '<path class="cia-loader__rings" d="M52 21v15M96 21v15"/></svg>';
}
function dots(group,selected){
 const result=[];
 for(let i=0;i<28;i++){
  const c=document.createElementNS(NS,'circle');
  const x=X+12.2+(i%7)*13.6,y=Y+12.7+Math.floor(i/7)*16.5;
  c.setAttribute('cx',x.toFixed(2));c.setAttribute('cy',y.toFixed(2));
  c.setAttribute('r','1.85');c.setAttribute('class','cia-loader__dot'+(i>=selected&&i<selected+3?' is-active':''));
  group.appendChild(c);result.push({c,x,y});
 }
 return result;
}
function render(n,p){
 const progress=smooth((p-.17)/.61),k=W+H+2-progress*(W+H+6);
 const front=clip(RECT,k,true),peeling=clip(RECT,k,false);
 const reverse=path(peeling.map(a=>[k-a[1],k-a[0]])),line=crease(k);
 const fly=smooth((p-.57)/.29),alpha=1-smooth((p-.65)/.24);
 const opacity=smooth((p-.17)/.11)*alpha;
 n.reveal.setAttribute('d',path(front));n.fold.setAttribute('d',reverse);
 n.mask.setAttribute('d',reverse);n.edge.setAttribute('d',reverse);
 n.fly.setAttribute('transform','translate('+(-25*fly).toFixed(2)+' '+(-21*fly).toFixed(2)+') rotate('+(-8*fly).toFixed(2)+' 74 80) scale('+(1-.035*fly).toFixed(3)+' 1)');
 n.fold.style.opacity=String(opacity);n.edge.style.opacity=String(opacity*.26);n.fly.style.opacity=String(alpha);
 n.crease.setAttribute('d',line);n.highlight.setAttribute('d',line);
 const a=Math.sin(progress*Math.PI)*.35*alpha;
 n.crease.style.opacity=String(a);n.highlight.style.opacity=String(a*.3);
 for(const d of n.reflected){
  d.c.setAttribute('cx',(X+k-(d.y-Y)).toFixed(2));
  d.c.setAttribute('cy',(Y+k-(d.x-X)).toFixed(2));
 }
}
function mount(){
 const root=document.documentElement,host=document.querySelector('[data-calendar-loader]');
 if(!host||!root.hasAttribute('data-app-loading'))return;
 const id='startup';
 host.innerHTML=markup(id);
 const at=name=>host.querySelector('[data-cia="'+name+'"]');
 dots(at('under-dots'),11);dots(at('front-dots'),8);
 const reflected=dots(at('reflected-dots'),8);
 reflected.forEach(d=>d.c.style.opacity='.13');
 const n={reveal:at('reveal'),fold:at('fold-face'),mask:at('fold-mask'),
  edge:at('edge'),fly:at('fly'),crease:at('crease'),highlight:at('highlight'),reflected};
 render(n,0);
 if(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 let frame=0,origin=0;
 const observer=new MutationObserver(()=>{
  if(!root.hasAttribute('data-app-loading')){cancelAnimationFrame(frame);observer.disconnect();}
 });
 observer.observe(root,{attributes:true,attributeFilter:['data-app-loading']});
 function tick(time){
  if(!root.hasAttribute('data-app-loading'))return;
  if(!origin)origin=time;
  if(!document.hidden)render(n,((time-origin)/DURATION)%1);
  else origin=time;
  frame=requestAnimationFrame(tick);
 }
 frame=requestAnimationFrame(tick);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});
else mount();
})();
