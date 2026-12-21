import * as T from "three";

// Eases a panorama in once its image has arrived. An image that is there from the
// first frame shows at once.
function reveal() {
  let from;
  return (texture, t) => {
    if (!texture?.image) {
      from = Infinity;
      return 0;
    }
    if (!SPLIT || from === undefined) from = -1;
    else if (from === Infinity) from = t;
    return T.MathUtils.smoothstep(t - from, 0, 0.4);
  };
}

export function atmosphere(scene, sky) {
  // Shows through in the lava sky until the desert panorama arrives.
  const plain = new T.DataTexture(new Uint8Array([214, 160, 132, 255]), 1, 1);
  plain.colorSpace = T.SRGBColorSpace;
  plain.needsUpdate = true;
  let desert, ocean;
  function load(url) {
    const texture = new T.TextureLoader().load(url);
    texture.colorSpace = T.SRGBColorSpace;
    return texture;
  }
  // The desert and sea panoramas only download when a world needs them.
  function want(kind) {
    if (kind === "hot") desert ??= load(SAND);
    else ocean ??= load(OCEAN);
  }
  if (!SPLIT) {
    want("hot");
    want("wet");
  }
  const skyIn = reveal(),
    sandIn = reveal(),
    seaIn = reveal();
  const uniforms = {
    sand: { value: plain },
    sea: { value: plain },
    ready: { value: 0 },
    hot: { value: 0 },
    wet: { value: 0 },
    ember: { value: 0 },
    bloom: { value: 0 },
    uSky: { value: sky },
    uvMatrix: { value: sky.matrix },
    night: { value: 0 },
    dusk: { value: 0 },
    time: { value: 0 },
  };
  const bg = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms,
      depthWrite: false,
      depthTest: false,
      vertexShader: `
    uniform mat3 uvMatrix;
    varying vec2 p;
    void main(){
     p=(uvMatrix*vec3(uv,1.)).xy;
     gl_Position=vec4(position.xy,1.,1.);
    }`,
      fragmentShader: `
   uniform sampler2D uSky,sand,sea; uniform float hot,wet,ember,bloom,ready;
   uniform float night, dusk, time;
   varying vec2 p;
   float hash(vec2 q){return fract(58.398*fract(dot(fract(q*vec2(.1031,.1137)),vec2(42.56,52.32))));}
   void main(){
    float baseW=max(0.,1.-hot-wet-ember-bloom);
    vec3 outCol=vec3(0.);
    vec3 rawSky=vec3(0.);
    float lum=0.;
    if(baseW>.001 || bloom>.001){
      rawSky=texture2D(uSky,p).rgb;
      if(ready<1.){
        // Average linear colours of sky.webp, for the moments before it has arrived.
        vec3 soft=mix(vec3(0.144,0.539,0.884),vec3(0.019,0.165,0.644),smoothstep(.42,.9,p.y));
        soft=mix(vec3(0.324,0.439,0.826),soft,smoothstep(.3,.46,p.y));
        rawSky=mix(soft,rawSky,ready);
      }
      lum=dot(rawSky,vec3(.299,.587,.114));
    }

    if(baseW>.001){
      // Crisp alpine daylight boost: deeper sky blues, sunlit clarity, zero milky washout.
      vec3 c=clamp((rawSky-.38)*1.08+.40,0.,1.5);
      float upBand=smoothstep(.42,.95,p.y);
      float skyMask=smoothstep(.0,.26,rawSky.b-rawSky.r);
      c=mix(c,c*vec3(.92,1.02,1.16),upBand*skyMask*.45);

      float dayFade=(1.-night)*(1.-ember)*(1.-bloom);
      // Subtle atmospheric horizon scattering kiss.
      if(dayFade>.001){
        float hBand=exp(-abs(p.y-.47)*11.);
        c+=vec3(.12,.09,.04)*hBand*dayFade*.42;
      }

      // Gentle high-altitude drifting cirrus wisps + golden solar corona.
      if(night<.85 && ember<.85 && bloom<.85){
        if(p.y>.56 && skyMask>.01){
          float drift=time*.008;
          float wisp=sin(p.x*11.+drift*6.+p.y*2.4)*sin(p.y*18.-p.x*4.+drift*3.);
          float wMask=smoothstep(.58,.96,wisp)*smoothstep(.56,.82,p.y)*(1.-smoothstep(.92,1.,p.y))*skyMask;
          c+=vec3(.16,.19,.24)*wMask*(1.-night*.7)*(1.-ember)*(1.-bloom)*.65;
        }
        vec2 sp=(p-vec2(.04,.95))*vec2(1.45,1.);
        float sd=dot(sp,sp);
        if(sd<1.2){
          float corona=exp(-sd*6.5)*.38+exp(-sd*26.)*.52;
          c+=vec3(1.0,.82,.48)*corona*dayFade*(1.-wet*.65);
        }
      }

      if(dusk>.001){
        float low=1.-smoothstep(.38,.91,p.y);
        vec3 sunset=rawSky*vec3(1.30,.64,.58)+vec3(.42,.048,.012)*low;
        sunset+=vec3(.16,.02,.22)*smoothstep(.65,1.,p.y)*low;
        c=mix(c,sunset,clamp(dusk,0.,1.));
      }

      if(night>.001){
        float blue=smoothstep(.34,.69,p.y)*smoothstep(.0,.28,rawSky.b-rawSky.r);
        vec3 polar=rawSky*vec3(.09,.17,.46)*mix(1.,.10,blue);
        if(blue>.001){
          // Soft indigo zenith gradient and crisp moonlit peak rim.
          polar+=vec3(.018,.032,.10)*blue*smoothstep(.5,.96,p.y);
          polar+=vec3(.05,.13,.24)*exp(-abs(p.y-.46)*10.)*(1.-ember)*.55;

          // Delicate nebula veil (single cheap trig pair).
          float neb=.5+.5*sin(p.x*5.2+p.y*2.4+time*.04);
          polar+=vec3(.025,.05,.12)*neb*neb*blue*.7;

          // Multi-temperature twinkling starfield (skip distance/sin on 92% of pixels).
          vec2 q=p*vec2(372.,144.);
          float r=hash(floor(q));
          if(r>.922){
            vec2 sf=fract(q)-.5;
            float r2=fract(r*17.3);
            float star=1.-smoothstep(.00014,.021,dot(sf,sf));
            float twinkle=.64+.36*sin(3.8*time+r*420.);
            vec3 starCol=mix(vec3(.78,.9,1.),vec3(1.,.91,.74),step(.62,r2));
            polar+=starCol*(star*twinkle*1.32)*blue;
          }

          // Primary emerald -> cyan -> violet aurora curtain with shimmering vertical rays.
          float u=p.x*14.+.26*time+p.y*.68;
          float wave=sin(u+.72*sin(u*1.35))*.075;
          float v=p.y-.54-wave;
          if(abs(v)<.36){
            float light=exp(-abs(v)*8.5)*smoothstep(-.04,.048,v);
            float rays=.56+.24*sin(72.*u)+.16*sin(31.*u);
            vec3 glow=mix(vec3(.02,1.08,.62),vec3(.24,.28,1.0),smoothstep(0.,.14,v));
            glow=mix(glow,vec3(.56,.08,.95),smoothstep(.12,.24,v));
            polar+=blue*light*glow*rays*1.12;
          }

          // Secondary softer magenta-teal echo ribbon high across the sky.
          float u2=p.x*10.5-.19*time-p.y*.5;
          float wave2=sin(u2+.55*sin(u2*1.2))*.065;
          float v2=p.y-.68-wave2;
          if(abs(v2)<.32){
            float light2=exp(-abs(v2)*10.)*smoothstep(-.035,.04,v2);
            vec3 glow2=mix(vec3(.05,.88,.92),vec3(.88,.16,.78),smoothstep(0.,.16,v2));
            polar+=blue*light2*glow2*(.52+.24*sin(48.*u2))*.58;
          }
        }
        c=mix(c,polar,clamp(night,0.,1.));
      }
      outCol+=c*baseW;
    }

    vec2 uv=vec2(p.x,p.y*.66+.074);
    vec3 sandSky=vec3(0.);
    if(hot>.001 || ember>.001){
      sandSky=texture2D(sand,uv).rgb;
    }
    if(hot>.001){
      // Enrich sunset desert sky with radiant solar halo around sand.webp sun.
      vec3 warmSand=clamp((sandSky-.35)*1.12+.38,0.,1.5);
      warmSand=mix(warmSand,warmSand*vec3(1.08,.94,1.12),smoothstep(.56,.96,p.y)*.35);
      vec2 ssp=(p-vec2(.11,.82))*vec2(1.5,1.);
      float ssd=dot(ssp,ssp);
      if(ssd<1.4){
        warmSand+=vec3(1.1,.68,.28)*exp(-ssd*5.5)*.45;
      }
      outCol+=hot*warmSand;
    }
    if(wet>.001){
      vec3 seaSky=texture2D(sea,uv).rgb;
      vec3 crispSea=clamp((seaSky-.36)*1.10+.39,0.,1.5);
      // Sparkling tropical turquoise horizon haze without milky flatness.
      float seaH=exp(-abs(p.y-.45)*12.);
      crispSea+=vec3(.06,.24,.28)*seaH*.45;
      vec2 csp=(p-vec2(.28,.88))*vec2(1.4,1.);
      float csd=dot(csp,csp);
      if(csd<1.1){
        crispSea+=vec3(.88,.95,1.)*exp(-csd*7.)*.22;
      }
      outCol+=wet*crispSea;
    }
    if(ember>.001){
      // Dramatic dark volcanic ash plumes underlit by molten lava firelight.
      vec2 q=vec2(p.x*7.,p.y*9.);
      float ash=sin(q.x+1.25*sin(q.y*1.28+time*.06)+time*.035)*sin(q.y*1.65-q.x*.6-time*.04);
      ash+=.44*sin(q.x*2.6+q.y*1.4)*sin(q.y*3.0+time*.07);
      float low=1.-smoothstep(.34,.92,p.y);
      float zenith=smoothstep(.56,.98,p.y);
      float sandLum=dot(sandSky,vec3(.3,.5,.2));
      vec3 fire=mix(vec3(.24,.045,.075),vec3(.78,.18,.08),low)*(.55+.65*sandLum);
      // Deep molten horizon flare that kisses bloom softly.
      fire+=vec3(1.32,.26,.04)*low*low*.82;
      // Glowing ember undersides on drifting ash clouds.
      float cloudEdge=smoothstep(.08,1.15,ash);
      float darkCore=smoothstep(-.85,.25,ash);
      fire+=vec3(.92,.22,.03)*cloudEdge*(.28+.72*low);
      fire*=mix(.62,1.08,darkCore);
      // Deep smoky crimson contrast high overhead.
      fire=mix(fire,fire*vec3(.55,.32,.46),zenith*.48);
      // Distant rising incandescent ember sparks (guarded for ~96% skipped pixels).
      if(low>.001){
        vec2 eq=vec2(p.x*58.,p.y*28.-time*1.35);
        float er=hash(floor(eq));
        if(er>.958){
          vec2 ef=fract(eq)-.5;
          float spark=1.-smoothstep(.0004,.048,dot(ef,ef));
          fire+=vec3(1.45,.58,.14)*spark*low*(.55+.45*sin(6.*time+er*90.));
        }
      }
      outCol+=ember*fire;
    }
    if(bloom>.001){
      // Velvety violet-indigo dream dusk with a luminous ringed gas giant.
      float up=smoothstep(.36,.95,p.y);
      vec3 dream=mix(vec3(.04,.38,.48),vec3(.065,.022,.22),up)*(.48+.72*lum);
      // Vivid cyan-magenta bioluminescent horizon ribbon.
      dream+=vec3(.72,.10,.56)*exp(-abs(p.y-.52)*8.5)*.62;
      dream+=vec3(.06,.62,.68)*exp(-abs(p.y-.42)*11.)*.34;
      // Subtle drifting nebula wisps.
      float nw=.5+.5*sin(p.x*6.5+time*.04+p.y*3.2);
      dream+=vec3(.24,.06,.38)*nw*nw*up*.28;

      // Jewel-tinted twinkling stars (skip math on ~91% of pixels).
      if(up>.001){
        vec2 cell=p*vec2(372.,144.);
        float r=hash(floor(cell));
        if(r>.914){
          vec2 sf=fract(cell)-.5;
          float r2=fract(r*23.7);
          vec3 sCol=mix(vec3(.55,.95,1.),vec3(1.,.65,.98),step(.5,r2));
          sCol=mix(sCol,vec3(1.,.96,.85),step(.82,r2));
          dream+=sCol*(1.-smoothstep(.0002,.024,dot(sf,sf)))*up*(.65+.35*sin(3.2*time+r*400.))*1.35;
        }
      }

      // Crisp ringed planet with Cassini gap, atmospheric rim, and ring shadow (bounded!).
      vec2 q=(p-vec2(.67,.6))/vec2(.586,1.44);
      float qq=dot(q,q);
      if(qq<.22){
        float d=sqrt(qq),R=.108;
        float disc=1.-smoothstep(R-.0025,R,d);
        vec2 sun2=vec2(.6222,.7828);
        float ndl=dot(q,sun2)/R;
        float shade=smoothstep(-.75,.85,ndl);
        float limb=smoothstep(.45,1.,d/R);
        float bandPat=sin(q.y*125.+6.5*sin(q.x*16.+.02*time));
        vec3 darkSide=vec3(.18,.055,.32);
        vec3 litSide=mix(vec3(.92,.44,.72),vec3(1.12,.78,.80),.5+.5*bandPat);
        vec3 planet=mix(darkSide,litSide,shade)*(.9+.12*bandPat);
        // Luminous sunlit crescent rim (catches subtle bloom!).
        planet+=vec3(1.25,.82,1.05)*limb*limb*smoothstep(.15,.95,ndl)*.55;

        // Double-banded tilted ring system with crisp Cassini division.
        vec2 w=vec2(q.x*.94+q.y*.34,(q.y*.94-q.x*.34)*4.1);
        float e=length(w);
        float ringA=smoothstep(R*1.36,R*1.42,e)*(1.-smoothstep(R*1.82,R*1.88,e));
        float ringB=smoothstep(R*1.94,R*2.00,e)*(1.-smoothstep(R*2.32,R*2.38,e));
        float ringTex=.62+.38*sin(e*440.);
        float ringMask=(ringA+ringB*.78)*ringTex;
        // Soft shadow cast by planet body onto the back-left ring arc.
        float ringShadow=mix(.28,1.,smoothstep(-.18,.08,dot(q,sun2)));
        float ringVis=(w.y<0.?1.:1.-disc);
        vec3 ringCol=mix(vec3(.78,.54,1.05),vec3(1.18,.84,.96),smoothstep(R*1.36,R*2.32,e));
        dream=mix(dream,planet,disc);
        dream+=ringCol*ringMask*ringVis*(w.y<0.?1.:ringShadow)*.78;
        // Soft atmospheric corona halo around the planet.
        dream+=vec3(.78,.32,.86)*exp(-max(0.,d-R)*13.)*.32*(1.-disc);
      }
      outCol+=bloom*dream;
    }

    gl_FragColor=vec4(outCol,1.);
    #include <colorspace_fragment>
   }`,
    }),
  );
  bg.renderOrder = -1000;
  bg.frustumCulled = false;
  scene.add(bg);
  function update(t, night, dusk, hot, wet, ember, bloom) {
    if (hot > 0.01 || ember > 0.01) want("hot");
    if (wet > 0.01) want("wet");
    if (desert?.image) uniforms.sand.value = desert;
    if (ocean?.image) uniforms.sea.value = ocean;
    uniforms.ready.value = skyIn(sky, t);
    uniforms.ember.value = ember;
    uniforms.bloom.value = bloom;
    // The mountain sky fills in for a panorama that is still on its way.
    uniforms.hot.value = hot * sandIn(desert, t);
    uniforms.wet.value = wet * seaIn(ocean, t);
    sky.updateMatrix();
    uniforms.time.value = t;
    uniforms.night.value = night;
    uniforms.dusk.value = dusk;
  }
  update.want = want;
  return update;
}

export function glacial(material, sky, amount) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.skyTexture = { value: sky };
    shader.fragmentShader =
      "uniform sampler2D skyTexture;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
     vec3 viewDir=normalize(vViewPosition);
     vec3 nNorm=normalize(normal);
     vec3 ref=reflect(-viewDir,nNorm);
     vec2 lookup=clamp(vec2(.5+ref.x*.51,.17+.64*ref.y),0.01,0.99);
     lookup.y+=texture2D(map,vMapUv).r*.027;
     float ndv=max(dot(nNorm,viewDir),0.);
     float fres=(1.-ndv)*(1.-ndv);
     float weight=.09+.52*fres;
     vec3 env=texture2D(skyTexture,lookup).rgb;
     outgoingLight+=env*weight*${amount.toFixed(2)}*smoothstep(.0,.14,outgoingLight.b);
     #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => "glacial-" + amount.toFixed(2);
}
