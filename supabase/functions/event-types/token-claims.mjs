// Google access tokens are opaque; trust only Google's introspection response.
export function validateTokenClaims(claims,clientId) {
  if(typeof clientId!=='string'||!clientId.endsWith('.apps.googleusercontent.com'))return false;
  const audience=claims?.aud||claims?.audience;
  const presenter=claims?.azp||claims?.issued_to;
  if(audience!==clientId||(presenter&&presenter!==clientId))return false;
  const scopes=new Set(String(claims?.scope||'').split(/\s+/));
  return Number(claims?.expires_in)>0&&scopes.has('https://www.googleapis.com/auth/calendar.events');
}
export async function readLimitedJson(request,limit=16384) {
  if(Number(request.headers.get('content-length'))>limit)throw Object.assign(new Error('BODY_LIMIT'),{status:413});
  const reader=request.body?.getReader();
  if(!reader)throw Error('INVALID_JSON');
  let total=0;const chunks=[];
  try{
    while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit){await reader.cancel();throw Object.assign(new Error('BODY_LIMIT'),{status:413});}chunks.push(value);}
    const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
    return JSON.parse(new TextDecoder().decode(bytes));
  }finally{reader.releaseLock();}
}
