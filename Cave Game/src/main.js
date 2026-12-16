import * as THREE from "three";
import { PointerLockControls } from "three/addons/controls/PointerLockControls.js";
import { CELL } from "./sections.js";
import { buildLevel, key, loadLevel } from "./level.js";
import { createPlayer } from "./player.js";
import { createSound } from "./sound.js";
import { createEffects } from "./effects.js";
import { createGear } from "./gear.js";
import { createClearing } from "./clearing.js";
import { createMap } from "./map.js";

const el = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const name = ["gallery","sample"].includes(params.get("level")) ? params.get("level") : "descent";
const level = await loadLevel(name);
const scene = new THREE.Scene();
const built = buildLevel(level);
built.warnings.forEach( message => console.warn(message) );
scene.background = new THREE.Color(0x09111a);
scene.fog = new THREE.FogExp2(0x09111a,level.fog ?? 2.2/(built.view*CELL));
scene.add(built.group,new THREE.HemisphereLight(0xc7dcf7,0x8c7f70,level.ambient ?? .6));
scene.updateMatrixWorld(true);

const renderer = new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.16;
document.body.appendChild(renderer.domElement);
const camera = new THREE.PerspectiveCamera(72,1,.065,(built.view+1)*CELL*1.8);
scene.add(camera);
function resize() {
    camera.aspect = innerWidth/innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth,innerHeight);
}
resize();
window.addEventListener("resize",resize);

const sound = createSound();
sound.bind(built);
const effects = createEffects(built,scene,level,camera,sound);
const player = createPlayer(built,level.spawn,camera,sound,effects);
const controls = new PointerLockControls(camera,renderer.domElement);
const gear = createGear(built,level,player,camera,sound,notify,finish);
const clearing = createClearing(built,camera,sound,notify);
const map = createMap(built,player,gear,level);
const keys = new Set();
let time=0, expiry=0, played=false, complete=false, debug=false, beam="wide";
if ( params.has("pose") ) {
    const values = params.get("pose").split(",").map(Number);
    if ( values.length===5 && values.every(Number.isFinite) ) {
        const [x,y,z,yaw,pitch] = values;
        player.feet.set(x,y,z);
        player.locate();
        camera.position.set(x,y+1.65,z);
        camera.rotation.set(pitch,yaw,0,"YXZ");
        el("overlay").hidden = true;
    }
}

function notify( message, seconds=3 ) {
    el("notice").textContent = message;
    el("notice").classList.add("show");
    expiry = time+seconds;
}

function finish() {
    complete = true;
    sound.beep(1290);
    controls.unlock();
}

function recover( heat=false ) {
    player.reset();
    keys.clear();
    el("heat").style.opacity = 0;
    notify(heat ? "Suit overheated · Recovered at checkpoint" : "Returned to checkpoint");
}

const settings = ["scheme","volume","reduced"];
el("reduced").checked = matchMedia("(prefers-reduced-motion: reduce)").matches;
try {
    const saved = JSON.parse(localStorage.getItem("cave.preferences"));
    if ( saved ) {
        el("scheme").value = saved.scheme==="WASD" ? "WASD" : "ESDF";
        el("volume").value = saved.volume;
        el("reduced").checked = !!saved.reduced;
    }
} catch { /* Settings remain usable with storage disabled. */ }

const bindings = {
    ArrowUp:"forward", ArrowLeft:"left", ArrowDown:"back", ArrowRight:"right",
    ShiftLeft:"run", ShiftRight:"run", KeyC:"down", Space:"lift"
};
function preferences() {
    const scheme = el("scheme").value;
    const lift = scheme==="ESDF" ? "A / Space" : "Space";
    const labels = [[scheme,"Move"],[lift,"Lift"],["Shift","Run"],["R","Interact"],["Q","Throw flare"],
        ["T","Toss TNT"],["Click / Z","Hold helmet laser"],
        ["G","Sonar + bearing"],["B","Place marker"],["M","Survey map"],["[ ]","Map levels"],
        ["L","Headlamp"],["V","Beam width"],["X","Toggle hover"],["C","Descend"],["I","Cell info"],["Esc","Pause"],["Arrows","Move"]];
    el("basics").innerHTML = labels.slice(0,2).concat([["R","Use"],["Mouse","Look"]]).map(([k,v])=>`<span><kbd>${k}</kbd> ${v}</span>`).join("");
    el("bindings").innerHTML = labels.map(([k,v])=>`<span><kbd>${k}</kbd> ${v}</span>`).join("");
    for ( const k of "ESDFAW" ) delete bindings["Key"+k];
    [...scheme].forEach((ch,i)=>bindings["Key"+ch]=["forward","left","back","right"][i]);
    if ( scheme==="ESDF" ) bindings.KeyA = "lift";
    sound.volume(+el("volume").value/100);
    try {
        localStorage.setItem("cave.preferences",JSON.stringify({
            scheme,volume:el("volume").value,reduced:el("reduced").checked
        }));
    } catch { /* Session only. */ }
}
preferences();
settings.forEach(id=>el(id).addEventListener("input",preferences));
el("help").onclick = () => {
    const hidden = el("settings").hidden = !el("settings").hidden;
    el("basics").hidden = !hidden;
    el("help").textContent = hidden ? "Controls +" : "Controls −";
    el("help").setAttribute("aria-expanded",String(!hidden));
};
document.querySelector(`a[href="?level=${name}"]`).setAttribute("aria-current","page");
el("blurb").textContent = level.blurb;
const enter = el("enter");
enter.disabled = false;
enter.textContent = {descent:"Descend ↓",sample:"Begin training",gallery:"Explore"}[name];
enter.onclick = () => {
    if ( complete ) return location.reload();
    el("error").textContent = "";
    try { sound.init(); } catch (error) { console.warn("Audio unavailable",error); }
    controls.lock();
};
el("restore").onclick = () => { recover(); enter.click(); };
document.addEventListener("pointerlockerror",()=>{
    sound.pause();
    el("error").textContent = "Mouse capture unavailable. Click again to retry.";
});
function clear() {
    keys.clear();
    player.stop();
}
controls.addEventListener("lock",()=>{
    el("overlay").hidden = true;
    el("hud").hidden = false;
    if ( !played ) notify(name==="gallery" ? "Inspect the kit · I for cell details" : "Follow the red flares · G for a bearing · M for your map",5);
    played = true;
});
controls.addEventListener("unlock",()=>{
    clear();
    sound.pause();
    if ( map.open ) toggleMap(true);
    el("hud").hidden = true;
    el("overlay").hidden = false;
    el("notice").classList.remove("show");
    el("heat").style.opacity = 0;
    el("restore").hidden = complete;
    const logs = gear.logs;
    el("journal").hidden = !logs.length;
    el("records").textContent = logs.join("\n\n");
    enter.textContent = complete ? "Play again" : "Resume";
    el("blurb").textContent = complete ?
        "Survey complete. All logs recovered and crew accounted for. "+map.count+" chambers charted in "+Math.floor(time/60)+"m "+Math.floor(time%60)+"s." :
        (gear.objective ? gear.objective+" · " : "")+map.count+(map.count===1 ? " chamber charted. " : " chambers charted. ")+level.blurb;
    if ( complete && name==="sample" ) el("blurb").textContent = "Training complete. Your first field log is safe. Choose Descent to begin the expedition.";
});
window.addEventListener("blur",()=>{
    clear();
    if ( controls.isLocked ) controls.unlock();
});

function toggleMap( pausing=false ) {
    clear();
    map.toggle();
    if ( map.open ) sound.pause();
    else if ( !pausing ) sound.init();
    controls.pointerSpeed = map.open ? 0 : 1;
    el("dot").hidden = el("prompt").hidden = map.open;
    el("notice").classList.remove("show");
}
document.addEventListener("mousedown",e=>{
    if ( controls.isLocked && !map.open && e.button===0 ) keys.add("laser");
});
document.addEventListener("mouseup",e=>{
    if ( e.button===0 ) keys.delete("laser");
});
document.addEventListener("keydown",e=>{
    if ( !controls.isLocked || e.metaKey || e.ctrlKey || e.altKey ) return;
    if ( e.code==="Space" || e.code.startsWith("Arrow") ) e.preventDefault();
    if ( e.repeat ) return;
    if ( e.code==="KeyM" ) return toggleMap();
    if ( map.open ) {
        if ( e.code==="BracketLeft" ) map.change(1);
        if ( e.code==="BracketRight" ) map.change(-1);
        return;
    }
    if ( bindings[e.code] ) keys.add(bindings[e.code]);
    switch ( e.code ) {
        case "KeyQ": gear.throwFlare(); break;
        case "KeyZ": keys.add("laserKey"); break;
        case "KeyT": clearing.toss(); break;
        case "KeyB": gear.mark(); break;
        case "KeyG": gear.ping(time); break;
        case "KeyR": gear.use(); break;
        case "KeyI": debug = !debug; break;
        case "KeyX":
            if ( player.grounded ) notify("Lift off first, then press X to hover.");
            else {
                keys.delete("lift");
                keys.delete("down");
                player.hover = !player.hover;
                sound.beep(510);
            }
            break;
        case "KeyL": beam = beam==="off" ? "wide" : "off"; sound.beep(360); break;
        case "KeyV": beam = beam==="focus" ? "wide" : "focus"; sound.beep(540); break;
    }
});
document.addEventListener("keyup",e=>keys.delete(e.code==="KeyZ" ? "laserKey" : bindings[e.code]));

const zones = ["Geothermal zone","Fault line","Slate passage","Upper galleries"];
const learned = new Set();
let previousLayer;
function visit() {
    if ( !map.visit() ) return;
    const c = player.cell;
    let hint;
    if ( name==="sample" ) {
        hint = c.type==="tee" ? "R activates beacons · Follow the east tunnel to the chimney." :
            c.type==="chimney" ? "Look up. Hold Space to rise, then X to hover." :
            c.type==="well" ? "Fly west over the lava. C lowers you onto dry ground." :
            c.liquid ? "Stay airborne. Heat builds on contact." : "";
    } else if ( name==="descent" ) {
        if ( previousLayer!==undefined && c.y!==previousLayer ) hint = zones[c.y]+" · Level "+(4-c.y);
        else if ( c.faces.includes("down") && !learned.has("drop") ) {
            learned.add("drop");
            hint = "Drop ahead · Hold Space to rise · X to hover";
        } else if ( c.liquid && !learned.has("lava") ) {
            learned.add("lava");
            hint = "Fly across the lava · Hold Space to lift";
        }
    }
    if ( hint ) notify(hint,4);
    else if ( time>expiry && name!=="gallery" ) notify("Chamber "+String(map.count).padStart(2,"0")+" charted",1.25);
    previousLayer = c.y;
}
function set( id, text ) {
    if ( el(id).textContent!==text ) el(id).textContent = text;
}
function hud() {
    const c = player.grid;
    const heading = Math.round(player.heading)%360;
    const depth = Math.max(0,level.spawn.y*CELL+.15-player.feet.y).toFixed(1);
    set("depth",depth+" m");
    set("heading",String(heading).padStart(3,"0")+"° "+["N","NE","E","SE","S","SW","W","NW"][Math.round(heading/45)%8]);
    set("compass",name==="descent" ? zones[c.y] ?? "Shaft" : name==="gallery" ? "Gallery" : "Training");
    set("flareCount","Flares  "+gear.count);
    set("lamp","Lamp "+beam);
    set("objective",gear.objective);
    el("debug").hidden = !debug;
    if ( debug ) set("debug",name+"  "+key(c.x,c.y,c.z)+"\n"+(player.cell ?
        player.cell.type+" rot "+player.cell.rot+" · "+player.cell.faces.join(" ") : "open ground"));
    set("charge",clearing.status);
    const prompt = clearing.prompt || gear.prompt();
    el("dot").classList.toggle("cut",clearing.active);
    el("dot").style.setProperty("--cut",clearing.progress*360+"deg");
    set("prompt",prompt);
    el("dot").classList.toggle("active",prompt.startsWith("R"));
    el("flight").hidden = player.grounded;
    if ( !player.grounded ) set("flight",(player.hover?"Hover":player.flight?"Lift "+Math.round(player.spool*100)+"%":"Falling")+
        "   "+(player.vy>=0?"↑ ":"↓ ")+Math.abs(player.vy).toFixed(1)+" m/s\nX Hover   C Descend");
    el("heat").style.opacity = Math.max(player.heat,player.danger*.26);
    el("warning").hidden = player.danger < .45 && player.heat <= 0;
    set("warning",player.heat>0 ? "Suit heat "+Math.ceil(player.heat*100)+"%" : "High temperature");
    if ( time>=expiry ) el("notice").classList.remove("show");
}

let previous, preview=0;
renderer.setAnimationLoop(ms=>{
    const dt = previous===undefined ? 0 : Math.min(.06,(ms-previous)/1000);
    previous = ms;
    const reduced = el("reduced").checked;
    if ( controls.isLocked && !map.open ) {
        time += dt;
        player.update(dt,keys,time,reduced);
        if ( player.heat>=1 || player.feet.y < -40 ) recover(player.heat>=1);
        clearing.update(dt,keys.has("laser") || keys.has("laserKey"),reduced);
        gear.update(dt,time);
        effects.update(dt,preview+time,player,beam,reduced);
        sound.update(player,camera,time,gear);
        visit();
        hud();
    } else if ( !played ) {
        preview += dt;
        effects.update(dt,preview,player,beam,reduced);
    }
    renderer.render(scene,camera);
});
