import * as THREE from "three";

function seeded( seed ) {
    let s = seed >>> 0;
    return function () {
        s = ( s * 1664525 + 1013904223 ) >>> 0;
        return s / 4294967296;
    };
}

// Mottled rock: grain plus layered soft blotches, wrapped so it tiles. Used as
// both the colour base and the bump map.
function rockCanvas( seed, size = 512 ) {
    const rand = seeded( seed );
    const canvas = document.createElement( "canvas" );
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext( "2d" );
    ctx.fillStyle = "#808080";
    ctx.fillRect( 0, 0, size, size );

    for ( let pass = 0; pass < 3; pass++ ) {
        const count = [ 40, 160, 900 ][ pass ];
        const radius = [ 120, 40, 9 ][ pass ];
        for ( let i = 0; i < count; i++ ) {
            const v = 90 + Math.floor( rand() * 70 );
            const x = rand() * size;
            const y = rand() * size;
            const r = radius * ( 0.4 + rand() );
            // Repeat blotches that cross an edge on the far side so the tile wraps.
            for ( const ox of [ 0, -size, size ] ) {
                for ( const oy of [ 0, -size, size ] ) {
                    const bx = x + ox;
                    const by = y + oy;
                    if ( bx + r < 0 || bx - r > size || by + r < 0 || by - r > size ) {
                        continue;
                    }
                    const g = ctx.createRadialGradient( bx, by, 0, bx, by, r );
                    g.addColorStop( 0, `rgba(${ v },${ v },${ v },${ 0.5 - pass * 0.1 })` );
                    g.addColorStop( 1, `rgba(${ v },${ v },${ v },0)` );
                    ctx.fillStyle = g;
                    ctx.fillRect( bx - r, by - r, r * 2, r * 2 );
                }
            }
        }
    }

    const img = ctx.getImageData( 0, 0, size, size );
    const d = img.data;
    for ( let i = 0; i < d.length; i += 4 ) {
        const n = ( rand() - 0.5 ) * 28;
        d[ i ] = d[ i + 1 ] = d[ i + 2 ] = Math.max( 0, Math.min( 255, d[ i ] + n ) );
    }
    ctx.putImageData( img, 0, 0 );
    return canvas;
}

function tinted( canvas, tint ) {
    const out = document.createElement( "canvas" );
    out.width = canvas.width;
    out.height = canvas.height;
    const ctx = out.getContext( "2d" );
    ctx.drawImage( canvas, 0, 0 );
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = tint;
    ctx.fillRect( 0, 0, out.width, out.height );
    return out;
}

function texture( canvas ) {
    const tex = new THREE.CanvasTexture( canvas );
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
}

// Triplanar rock: colour and bump are projected along each world axis and
// blended by the surface normal, so no face of a carved cell is stretched.
const TILE = 3;

// Periodic fracture network, with warped boundaries and several grain sizes.
function stone( seed ) {
    const canvas = rockCanvas( seed );
    const ctx = canvas.getContext( "2d" );
    const size = canvas.width;
    const img = ctx.getImageData( 0, 0, size, size );
    const rand = seeded( seed );
    const grid = Array.from( { length: 65536 }, () => rand() );
    const sample = ( x, y, n ) => grid[ ( x & ( n - 1 ) ) + 256 * ( y & ( n - 1 ) ) ];
    function grain( x, y, n ) {
        const a = Math.floor( x*n ), b = Math.floor( y*n );
        const u = x*n-a, v = y*n-b;
        return ( sample(a,b,n)*(1-u) + sample(a+1,b,n)*u )*(1-v)
            + ( sample(a,b+1,n)*(1-u) + sample(a+1,b+1,n)*u )*v;
    }
    for ( let i = 0; i < size*size; i++ ) {
        const u = i % size / size, v = Math.floor( i / size ) / size;
        const mid = grain(u,v,32), detail = grain(u,v,128);
        const x = u*8 + mid*0.26 + detail*0.07;
        const y = v*8 + grain(v,u,32)*0.27 + grain(v,u,128)*0.06;
        let d1 = 10, d2 = 10, tone = 0;
        for ( let a = Math.floor(x)-1; a <= Math.floor(x)+1; a++ ) {
            for ( let b = Math.floor(y)-1; b <= Math.floor(y)+1; b++ ) {
                const d = (x-a-sample(a,b,8))**2 + (y-b-sample(b+3,a,8))**2;
                if ( d < d1 ) { d2 = d1; d1 = d; tone = sample(a+2,b+1,8); }
                else if ( d < d2 ) d2 = d;
            }
        }
        const crack = Math.exp( -24 * ( d2 - d1 ) ) * grain(u,v,4);
        const value = img.data[i*4] + (tone-.5)*40 + (mid-.5)*69 + (detail-.5)*48 - crack*110;
        img.data.fill( value, i*4, i*4+3 );
    }
    ctx.putImageData( img, 0, 0 );
    return canvas;
}

export const survey = {
    uOrigin: { value: new THREE.Vector3() }, uRadius: { value: -5 },
    uClock: { value: 0 }, uHot: { value: 0 }, uDescent: { value: 0 }
};

function rock( seed, tint, roughness ) {
    const base = stone( seed );
    const bump = new THREE.CanvasTexture( base );
    bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
    const material = new THREE.MeshStandardMaterial( {
        bumpMap: bump,
        bumpScale: 0.6,
        map: texture( tinted( base, tint ) ),
        metalness: 0,
        roughness
    } );

    material.onBeforeCompile = ( shader ) => {
        Object.assign( shader.uniforms, survey );
        shader.uniforms.uTile = { value: 1 / TILE };

        shader.vertexShader = shader.vertexShader
            .replace( "#include <common>", `#include <common>
                attribute float shelter;
                uniform float uHot, uClock;
                varying float vShelter;
                varying vec3 vTriPos;
                varying vec3 vTriNormal;` )
            .replace( "#include <project_vertex>", `#include <project_vertex>
                vShelter = shelter;
                vTriPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
                vTriNormal = normalize( mat3( modelMatrix ) * objectNormal );
                gl_Position.x += gl_Position.w * uHot * 0.0026 * sin( vTriPos.y * 7. + uClock * 6. + vTriPos.x * 3. );` );

        shader.fragmentShader = shader.fragmentShader
            .replace( "#include <common>", `#include <common>
                uniform float uTile, uRadius, uDescent, uFracture;
                uniform vec3 uOrigin;
                varying float vShelter;
                varying vec3 vTriPos;
                varying vec3 vTriNormal;
                vec3 triWeights() {
                    vec3 w = pow( abs( vTriNormal ), vec3( 4.0 ) );
                    return w / ( w.x + w.y + w.z );
                }
                vec4 triSample( sampler2D tex, vec3 p ) {
                    vec3 w = triWeights();
                    return texture2D( tex, p.yz * uTile ) * w.x
                        + texture2D( tex, p.xz * uTile ) * w.y
                        + texture2D( tex, p.xy * uTile ) * w.z;
                }` )
            .replace( "#include <map_fragment>", `
                vec3 stone = triSample( map, vTriPos ).rgb;
                float layer = vTriPos.y + dot( vTriPos.xz, vec2(.16,.08) ) + .14 * sin(vTriPos.z * 2.) + stone.r * .7;
                float band = sin(layer * 12.0) * .11 + sin(layer * 29.0) * .06;
                float vein = 1. - smoothstep(.008,.045,abs(sin(layer * 2.6)));
                float floorMask = smoothstep(.45,.92,vTriNormal.y);
                #ifdef LOOSE_STONE
                    floorMask = 0.;
                    vein *= .38;
                    band += .12*sin(layer*46.);
                #endif
                float wet = smoothstep(.35,.78,.5 + .25*sin(vTriPos.z*1.6+vTriPos.y) + .28*cos(vTriPos.x*2.4+layer));
                vec3 basalt = vec3(.44,.38,.41);
                vec3 strata = mix(basalt,vec3(.52,.65,.79),smoothstep(3.,6.,vTriPos.y));
                strata = mix(strata,vec3(.63,.97,1.19),smoothstep(9.,12.,vTriPos.y));
                strata = mix(strata,vec3(1.55,1.22,.92),smoothstep(15.,18.,vTriPos.y));
                vec3 tint = mix(vec3(.92,1.,1.12),strata,uDescent);
                vec3 gravel = triSample(map,vTriPos*4.3).rgb;
                stone = mix(stone*(1.+band),gravel*1.23,floorMask*.69);
                diffuseColor.rgb *= (stone + vein * vec3(.06,.075,.08)) * tint * vShelter * (1.-wet*.25);` )
            .replace( "#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
                roughnessFactor = mix(.91,.32,wet);` )
            .replace( "#include <emissivemap_fragment>", `#include <emissivemap_fragment>
                float front = uRadius-distance(vTriPos,uOrigin);
                float echo = smoothstep(-.16,.0,front)*(1.-smoothstep(.0,1.8,front));
                totalEmissiveRadiance += vec3(.09,.82,.74)*echo*(.2+vein+stone.r*3.);
                float fault = smoothstep(.82,.96,wet) * vein * uDescent * (1.-smoothstep(.3,2.6,vTriPos.y));
                totalEmissiveRadiance += vec3(1.,.13,.01)*fault;
                #ifdef CAVE_IN
                    vec3 q = vTriPos;
                    float seam = (q.x+q.z)*2.7 + q.y*1.85 + .37*sin(q.y*5.) + stone.g*2.3;
                    float split = abs(sin(seam+sin(q.y*2.3)*.7));
                    float crack = 1.-smoothstep(.015,.08+uFracture*.18,split);
                    float gold = crack * smoothstep(.27,.7,vShelter) * (.45+2.9*uFracture);
                    totalEmissiveRadiance += vec3(1.,.33,.028) * gold;
                #endif` )
            .replace( "#include <bumpmap_pars_fragment>", `
                uniform sampler2D bumpMap;
                uniform float bumpScale;
                vec2 dHdxy_fwd() {
                    vec3 dx = dFdx( vTriPos );
                    vec3 dy = dFdy( vTriPos );
                    float h = triSample( bumpMap, vTriPos ).x;
                    float hx = triSample( bumpMap, vTriPos + dx ).x;
                    float hy = triSample( bumpMap, vTriPos + dy ).x;
                    return vec2( hx - h, hy - h ) * bumpScale;
                }
                vec3 perturbNormalArb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
                    vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );
                    vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );
                    vec3 vN = surf_norm;
                    vec3 R1 = cross( vSigmaY, vN );
                    vec3 R2 = cross( vN, vSigmaX );
                    float fDet = dot( vSigmaX, R1 ) * faceDirection;
                    vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
                    return normalize( abs( fDet ) * surf_norm - vGrad );
                }` );
    };
    return material;
}

// Glowing liquid: two layers of tileable noise scroll and warp each other to
// make drifting crust over molten colour. Unlit; fogged and tone mapped like
// everything else. `update( elapsed )` advances it.
const crust = texture( rockCanvas( 0x1a7a, 256 ) );
crust.colorSpace = THREE.NoColorSpace;

export function liquidMaterial( colour ) {
    const material = new THREE.ShaderMaterial( {
        fog: true,
        fragmentShader: `
            uniform vec3 uColour;
            uniform float uTime;
            uniform sampler2D uNoise;
            varying vec2 vUv;
            varying float vShore;
            #include <common>
            #include <fog_pars_fragment>
            void main() {
                vec2 uv = vUv * 2.0;
                float n1 = texture2D( uNoise, uv * 0.45 + vec2( uTime * 0.012, uTime * 0.02 ) ).r;
                float n2 = texture2D( uNoise, uv * 0.9 + vec2( -uTime * 0.017, uTime * 0.009 ) + ( n1 - 0.5 ) * 0.4 ).r;
                float n3 = texture2D( uNoise, uv * 1.8 + vec2( uTime * 0.03, -uTime * 0.024 ) + ( n2 - 0.5 ) * 0.25 ).r;
                // 0 = cooled crust, 1 = white hot
                float heat = clamp( ( n1 * 0.5 + n2 * 0.38 + n3 * 0.12 - 0.5 ) * 6.0 + 0.5, 0.0, 1.0 );
                heat = clamp((heat - .5)*1.45+.51,0.,1.);
                float crust = 1.0 - smoothstep( 0.35, 0.52, heat );
                float white = smoothstep( 0.58, 0.88, heat );
                float pulse = 0.9 + 0.1 * sin( uTime * 1.7 );
                vec3 hot = mix( uColour, vec3( 1.0 ), 0.35 ) * 1.3;
                vec3 molten = uColour * 0.75;
                vec3 dark = uColour * 0.06;
                vec3 colour = mix( mix( molten, hot, white ), dark, crust ) * pulse;
                gl_FragColor = vec4( colour + vShore * hot * 1.6, 1.0 );
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
                #include <fog_fragment>
            }`,
        uniforms: THREE.UniformsUtils.merge( [
            THREE.UniformsLib.fog,
            {
                uColour: { value: new THREE.Color( colour ) },
                uNoise: { value: crust },
                uTime: { value: 0 }
            }
        ] ),
        vertexShader: `
            attribute float shore;
            varying vec2 vUv;
            varying float vShore;
            #include <common>
            #include <fog_pars_vertex>
            void main() {
                vUv = uv;
                vShore = shore;
                vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
                gl_Position = projectionMatrix * mvPosition;
                #include <fog_vertex>
            }`
    } );
    material.uniforms.uNoise.value = crust;
    material.update = ( elapsed ) => {
        material.uniforms.uTime.value = elapsed;
    };
    return material;
}

export const materials = {
    ground: new THREE.MeshStandardMaterial( {
        color: 0x272d38,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
        roughness: 1
    } ),
    rock: rock( 0xc4e1, "#777d86", 0.95 )
};
