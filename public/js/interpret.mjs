export const fold = text => String(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
const pad = n => String(n).padStart(2,'0');
export const dayKey = d => [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-');
export const offset = (date,n) => new Date(date.getFullYear(),date.getMonth(),date.getDate()+n,12);
const weekdays = ['domingo','lunes','martes','miercoles','jueves','viernes','sabado'];
const months = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
export function parseDay(text,now=new Date()){
  const iso=text.match(/\b\d{4}-\d{2}-\d{2}\b/);
  if(iso){
    const date=new Date(iso[0]+'T12:00');
    return dayKey(date)===iso[0]?iso[0]:'';
  }
  const explicit=text.match(/\b(\d{1,2})(?:\s+de\s+|[/-])(\d{1,2}|[a-z]+)(?:(?:\s+de\s+|[/-])(\d{4}))?\b/);
  if(explicit){
    const [,d,m,y]=explicit;
    const index=/^\d+$/.test(m)?Number(m)-1:months.indexOf(m);
    if(index>=0&&index<12){
      const date=new Date(Number(y)||now.getFullYear(),index,+d,12);
      if(!y && dayKey(date)<dayKey(now))date.setFullYear(date.getFullYear()+1);
      if(date.getDate()===+d&&date.getMonth()===index)return dayKey(date);
    }
  }
  if(/\bpasado manana\b/.test(text))return dayKey(offset(now,2));
  if(/\bhoy\b/.test(text))return dayKey(now);
  if(/\bmanana\b/.test(text.replace(/\b(?:de|por|en) la manana\b/g,'')))return dayKey(offset(now,1));
  const index=weekdays.findIndex(name=>new RegExp('\\b'+name+'\\b').test(text));
  if(index!==-1)return dayKey(offset(now,(index-now.getDay()+7)%7 || (/proximo/.test(text)?7:0)));
  return '';
}
export function interpret(raw,now=new Date()){
  const text=fold(raw);
  const result={};
  const target=intent(text)==='move'?text.split(/\s+(?:al|para el|para)\s+/).pop():text;
  const date=parseDay(target,now);
  if(date)result.date=date;

  const time=target.match(/\b(?:a (?:las? )?|desde las )(\d{1,2})(?::([0-5]\d))?\s*(p\.?\s*m\.?|a\.?\s*m\.?|de la (?:tarde|noche|manana))?(?![\d:])/)
    || target.match(/\b(\d{1,2}):([0-5]\d)\s*(p\.?\s*m\.?|a\.?\s*m\.?)?\b/)
    || target.match(/\b(\d{1,2})()\s*(p\.?\s*m|a\.?\s*m)\b/);
  if(time&&+time[1]<24){
    let hour=+time[1];
    if(time[3]&&hour<=12)hour=hour%12+(/^(p|de la (tarde|noche))/.test(time[3])?12:0);
    result.time=pad(hour)+':'+(time[2]||'00');
  }
  const reminder=text.match(/(\d+)\s*(minutos?|min|horas?|dias?)\s+antes/);
  if(reminder){
    const n=Number(reminder[1])*({d:1440,h:60}[reminder[2][0]]||1);
    if(n<=40320)result.reminders=[n];
  }
  return result;
}
// Length of a requested free slot. Keep a missing duration distinct from zero.
export function requestedMinutes(raw) {
  const duration = fold(raw).match(/\b(\d+(?:[.,]\d+)?|una?|dos|tres|media)\s*(horas?|h|minutos?|min)\b(\s+y\s+media\b)?/);
  if (!duration) return 60;
  const [, amount, unit, half] = duration;
  const n = ({ un: 1, una: 1, dos: 2, tres: 3, media: .5 })[amount] ?? Number(amount.replace(',', '.'));
  const minutes = unit[0] === 'h' ? n * 60 + (half ? 30 : 0) : n;
  return Number.isInteger(minutes) ? minutes : 0;
}

export function intent(raw){
  const s=fold(raw).replace(/^[¿¡\s]+/,'');
  if(/^(mueve|mover|reprogramar?|cambiar?|pospon|aplazar?)\b/.test(s))return 'move';
  if(/^(eliminar?|borrar?|cancelar?|quitar?)\b/.test(s))return 'remove';
  if(/\b(libre[s]?|disponibilidad|huecos?|disponibles?)\b/.test(s)&&/^(hay|que|cuando|busca|encuentra|tengo|a que|dame|muestra|tienes|espacios|horas|estoy|como|en que)/.test(s))return 'free';
  if(/^(que (?:tengo|hay|eventos|citas|reuniones)|como (?:esta|se ve)|cuando (?:tengo|es)|muestra|ensena|dime|cuales|ver |mi agenda|tengo (?:algo|eventos|citas|reuniones)|a que hora)/.test(s))return 'agenda';
  return 'create';
}
