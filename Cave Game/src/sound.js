// All sounds are generated locally. A shared impulse response gives the
// individual sources a tail, with a longer audible decay in large chambers.
export function createSound() {
    let ctx, master, dry, wet, noise, reverb;
    const loops = {};
    const sources = {};
    let nextStone = 4, nextPop = 0, nextCrackle = 0;
    let volume = .65;
    const random = Math.random;

    function buffer( length, decay ) {
        const b = ctx.createBuffer( 1, Math.floor( ctx.sampleRate * length ), ctx.sampleRate );
        const data = b.getChannelData(0);
        for ( let i=0; i<data.length; i++ ) data[i] = (random()*2-1) * (1-i/data.length)**decay;
        return b;
    }

    function voice( type, freq ) {
        const src = type === "noise" ? ctx.createBufferSource() : ctx.createOscillator();
        const gain = ctx.createGain(), pan = ctx.createStereoPanner();
        let pitch;
        if ( type === "noise" ) {
            src.buffer = noise;
            src.loop = true;
            const filter = ctx.createBiquadFilter();
            filter.type = "lowpass";
            pitch = filter.frequency;
            src.connect(filter).connect(gain);
        } else {
            src.type = type;
            pitch = src.frequency;
            src.connect(gain);
        }
        pitch.value = freq;
        gain.gain.value = 0;
        gain.connect(pan);
        pan.connect(dry);
        pan.connect(reverb);
        return { src, pitch, level: gain.gain, pan: pan.pan };
    }

    function init() {
        if ( !window.AudioContext ) return;
        if ( ctx ) { ctx.resume(); return; }
        ctx = new AudioContext();
        noise = buffer( 3, 0 );
        master = ctx.createGain();
        master.gain.value = volume;
        master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
        dry = ctx.createGain();
        dry.connect(master);
        wet = ctx.createGain();
        wet.gain.value = .22;
        reverb = ctx.createConvolver();
        reverb.buffer = buffer( 3.4, 3.6 );
        reverb.connect(wet).connect(master);
        for ( const [id,type,freq] of [
            ["laser","triangle",510], ["lift","triangle",90], ["rotor","noise",300], ["rumble","noise",86],
            ["air","noise",430], ["hum","sine",119], ["lava","noise",265], ["fire","noise",4700]
        ] ) {
            const v = loops[id] = voice( type, freq );
            v.src.start( 0, type === "noise" ? random()*2 : 0 );
        }
        ctx.resume();
    }

    function play( type, start, end, level, duration, pan = 0, delay = 0 ) {
        if ( !ctx || !volume ) return;
        const t = ctx.currentTime + delay;
        const v = voice( type, start );
        v.pitch.setValueAtTime( start,t );
        v.pitch.exponentialRampToValueAtTime( end,t+duration );
        v.level.setValueAtTime( 0,t );
        v.level.linearRampToValueAtTime( level,t+.008 );
        v.level.exponentialRampToValueAtTime( .00001,t+duration );
        v.pan.value = pan;
        v.src.start( t, type === "noise" ? random()*2 : 0 );
        v.src.stop( t+duration+.01 );
    }

    let listener, yaw;
    function spatial( pos, range ) {
        if ( !pos || !listener ) return { amount: 0, pan: 0 };
        const dx = pos.x-listener.x, dz = pos.z-listener.z;
        const dist = pos.distanceTo(listener);
        return { amount: Math.max(0,1-dist/range)**2,
            pan: (dx*Math.cos(yaw)-dz*Math.sin(yaw))/Math.max(1,dist) };
    }

    function update( player, camera, t, gear ) {
        if ( !ctx ) return;
        listener = camera.position;
        yaw = camera.rotation.y;
        const now = ctx.currentTime;
        const spool = player.spool;
        wet.gain.setTargetAtTime( player.cell?.faces.length > 2 || player.flight ? .46 : .19,now,.25 );
        loops.lift.pitch.setTargetAtTime( 75+spool*162+Math.sin(t*20)*2,now,.084 );
        loops.rotor.pitch.setTargetAtTime( 130+spool*810,now,.1 );
        loops.lift.level.setTargetAtTime( spool*.058,now,.12 );
        loops.rotor.level.setTargetAtTime( spool*(.22+.035*Math.sin(t*49)),now,.16 );
        loops.rumble.level.setTargetAtTime( .12+.05*Math.cos(t*.63),now,.5 );
        let lava, fire;
        for ( const id of ["air","hum","lava","fire"] ) {
            const positions = id === "fire" ? sources.fire.concat(gear.activeTips()) : sources[id];
            let closest;
            for ( const p of positions ) {
                if ( !closest || p.distanceToSquared(listener) < closest.distanceToSquared(listener) ) closest = p;
            }
            const s = spatial( closest, id === "lava" ? 13 : 8 );
            loops[id].pan.setTargetAtTime( s.pan,now,.13 );
            loops[id].level.setTargetAtTime( s.amount * {air:.22,hum:.036,lava:.46,fire:.047}[id],now,.12 );
            if ( id === "lava" ) lava = s;
            if ( id === "fire" ) fire = s;
        }
        if ( t > nextStone ) {
            nextStone = t+8+random()*17;
            const pan = random()*1.8-.9;
            for ( let i=0; i<4; i++ ) play("noise",960+i*340,190,.075/(i+1),.18,pan,i*.13);
        }
        if ( lava.amount && t > nextPop ) {
            nextPop = t+.1+random()*.55;
            play("sine",65+random()*65,228,lava.amount*.13,.17,lava.pan);
        }
        if ( fire.amount && t > nextCrackle ) {
            nextCrackle = t+.05+random()*.27;
            play("noise",6300,700,fire.amount*.096,.049,fire.pan);
        }
    }

    return {
        init, update,
        bind( built ) {
            const cells = [...built.cells.values()];
            sources.air = cells.filter(c=>c.faces.includes("up") || c.faces.includes("down")).map(c=>c.group.position);
            sources.lava = cells.filter(c=>c.liquid).map(c=>c.group.position);
            sources.fire = built.flares.map(f=>f.light.position);
            sources.hum = built.lamps.map(l=>l.light.position);
        },
        pause() { ctx?.suspend(); },
        volume( v ) { volume = v; if ( ctx ) master.gain.setTargetAtTime(v,ctx.currentTime,.05); },
        beep( hz=790 ) { play("sine",hz,hz*1.22,.08,.2); },
        ping() { play("sine",1210,680,.13,1.6); play("sine",870,520,.05,1.4,0,.23); },
        land( impact ) { play("noise",640,80,impact*.84,.49); play("sine",128,42,impact*.22,.31); },
        laser( active, cutting ) {
            if ( !ctx ) return;
            const v = loops.laser;
            v.pitch.setTargetAtTime(cutting ? 340+Math.sin(ctx.currentTime*70)*17 : 510,ctx.currentTime,.024);
            v.level.setTargetAtTime(active ? (cutting ? .055 : .02) : 0,ctx.currentTime,.03);
        },
        collapse( blast ) {
            if ( blast ) {
                play("sine",145,32,.37,.82);
                play("noise",3500,120,.83,.54);
            }
            play("noise",470,55,.62,1.35);
            for ( let i=0; i<9; i++ ) play("noise",800+random()*1400,135,.19,.27,random()-.5,.08+i*.061);
        },
        impact( p ) {
            const s = spatial(p,22);
            play("triangle",920,237,s.amount*.17,.22,s.pan);
            play("noise",2100,340,s.amount*.32,.24,s.pan);
        },
        drip( p ) {
            const s = spatial(p,12);
            play("sine",690+random()*290,1580,s.amount*.095,.24,s.pan);
        },
        footstep( run ) {
            play("noise",350+random()*110,83,run ? .6 : .38,.26);
            play("noise",2670,350,.13,.18,0,.04);
            play("triangle",1770,1360,.017,.1,.23,.09);
            if ( run ) play("noise",940,220,.09,.39,-.08,.14);
        }
    };
}
