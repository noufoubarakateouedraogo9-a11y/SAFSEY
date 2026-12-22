export const deviceKey = "noir.preferences.v1";

// Set the correct colors before the initial browser paint.
export const firstPaint = `try{var p=JSON.parse(localStorage.getItem('${deviceKey}')||'{}'),r=document.documentElement;r.dataset.theme=p.theme==='dark'||p.theme==='system'&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';r.dataset.motion=p.reducedMotion?'reduce':'allow'}catch(e){}`;
