if ('serviceWorker' in navigator && window.isSecureContext) {
  const register=()=>navigator.serviceWorker.register('/service-worker.js', { updateViaCache: 'none' }).catch(()=>{/* The website works without installation. */});
  if(document.readyState==='complete')void register();
  else window.addEventListener('load',register,{once:true});
}
