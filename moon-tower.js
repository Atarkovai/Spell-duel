// Moon Tower. All distances are in the duel's world space, all times in active ms.
function createMoonTower(T, scene) {
  const PI = Math.PI, TAU = 2 * PI, { sin, cos, hypot } = Math;
  // Keep procedural details deterministic without consuming the bot's random stream.
  let seed = 24371;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const clamp = x => Math.max(0, Math.min(1, x));
  function surface(w, h = w) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c.getContext('2d');
  }
  function texture(ctx) {
    const t = new T.CanvasTexture(ctx.canvas);
    t.colorSpace = T.SRGBColorSpace;
    t.minFilter = T.LinearMipmapNearestFilter;
    return t;
  }
  function put(parent, name, geometry, material, x=0, y=0, z=0) {
    const o = new T.Mesh(geometry, material);
    o.name = name;
    o.position.set(x,y,z);
    parent.add(o);
    return o;
  }
  const root = new T.Object3D();
  root.name = 'Moon Tower';
  scene.add(root);
  function glow(c, x, y, r, colors) {
    const g = c.createRadialGradient(x,y,0,x,y,r);
    colors.forEach((col,i)=>g.addColorStop(i/(colors.length-1),col));
    c.fillStyle = g;
    c.fillRect(x-r,y-r,2*r,2*r);
  }
  function line(c, color, width, ...points) {
    c.strokeStyle=color; c.lineWidth=width;
    c.beginPath();
    for(const p of points) c.lineTo(...p);
    c.stroke();
  }
  function star(c,x,y,outer,inner,n,color) {
    c.fillStyle=color;
    c.beginPath();
    for(let i=0;i<n*2;i++) {
      const a=i*PI/n, r=i%2?inner:outer;
      c.lineTo(x+r*sin(a),y-r*cos(a));
    }
    c.closePath(); c.fill();
  }
  // Blend successively finer noise bands for stone, moon, sky and vapour.
  const grain=surface(128);
  const data=grain.createImageData(128,128);
  for(let i=0;i<data.data.length;i+=4) {
    data.data[i]=data.data[i+1]=data.data[i+2]=random()*255;
    data.data[i+3]=255;
  }
  grain.putImageData(data,0,0);
  function noise(c,w,h,opacity,scale=8) {
    c.save();
    for(let s=scale;s>=.5;s/=2) {
      c.globalAlpha=opacity;
      for(let x=0;x<w;x+=128*s) for(let y=0;y<h;y+=128*s)
        c.drawImage(grain.canvas,x,y,128*s,128*s);
      opacity*=.55;
    }
    c.restore();
  }
  function sky() {
    const c=surface(1536,640);
    c.fillStyle='#777'; c.fillRect(0,0,1536,640);
    noise(c,1536,640,.95,62);
    const pixels=c.getImageData(0,0,1536,640);
    const d=pixels.data;
    for(let j=0;j<640;j++) for(let i=0;i<1536;i++) {
      const p=4*(j*1536+i), altitude=j/640;
      const cloud=clamp((d[p]-102)/85);
      const v=cloud*cloud*(.4+altitude)*clamp(.54 + 1.5*altitude);
      const calm = clamp((Math.hypot((i-768)*.88,j-389)-11)/84);
      d[p]=4+calm*(v*24+altitude*6);
      d[p+1]=10+calm*(v*79+altitude*29);
      d[p+2]=24+calm*(v*107+altitude*48);
    }
    c.putImageData(pixels,0,0);
    for(let i=0;i<800;i++) {
      const x=random()*1536, y=random()*550;
      if(y>333 && Math.abs(x-768)<80)continue;
      c.fillStyle='rgba(207,239,255,'+random()+')';
      c.fillRect(x,y,1,1);
      if(i%45===0) star(c,x,y,random()*2+1,.58,4,'#e0f6ff');
    }
    put(root,'Midnight',new T.PlaneGeometry(180,75),
      new T.MeshBasicMaterial({map:texture(c),fog:false}),0,12,-48).renderOrder=2;
    const m=surface(384);
    glow(m,192,192,192,['#e8ffff','#36baff99','#168aff33','#046aff00']);
    m.save();
    m.beginPath(); m.arc(192,192,65,0,TAU);m.clip();
    glow(m,192,192,66,['#a1eaff','#53c3ff','#efffff']);
    m.globalCompositeOperation='overlay';
    noise(m,384,384,.8,12);
    m.globalCompositeOperation='source-over';
    for(let i=0;i<55;i++) {
      m.fillStyle=i%2?'#0071ae28':'#e6ffff48';
      m.beginPath();m.arc(132+random()*120,132+random()*120,1+random()*9,0,TAU);m.fill();
    }
    m.restore();
    const moon=put(root,'Moon',new T.PlaneGeometry(14,14),new T.MeshBasicMaterial({
      map:texture(m),transparent:true,depthWrite:false,fog:false
    }),5.2,17.75,-35);
    moon.renderOrder=-3;
    return moon;
  }
  const moon=sky();

  // A single textured disk. Gold, wet highlights and bevels share one depth.
  function paving() {
    const c=surface(1536);
    const unit=76.8;
    c.translate(768,768);
    c.fillStyle='#14162a'; c.fillRect(-768,-768,1536,1536);
    const ring=(r,w,col)=>{
      c.strokeStyle=col;c.lineWidth=w;
      c.beginPath();c.arc(0,0,r*unit,0,TAU);c.stroke();
    };
    for(let row=0;row<10;row++) {
      const count=row<5?24:48;
      const a=TAU/count;
      for(let i=0;i<count;i++) {
        c.save();c.rotate((i+(row%2)*.5)*a);
        const r=row*unit, R=r+unit;
        c.beginPath();
        c.arc(0,0,R-1,.001,a-.001);
        c.arc(0,0,r+1,a-.001,.001,true);
        c.closePath();
        c.fillStyle=['#343550','#343c5c','#383f5d','#42445f','#2c304a','#393c59'][Math.floor(random()*6)];
        c.fill(); c.strokeStyle='#181525'; c.lineWidth=1.3;c.stroke();
        c.strokeStyle='#b4bdee80'; c.lineWidth=1.6;
        c.beginPath();c.arc(0,0,R-3,.006,a-.004);c.stroke();
        line(c,'#8792c080',1.3,[r+3,2],[R-4,2]);
        if(random()<.45)line(c,'#10162b92',1,[R-2,8],[R-14,15],[R-18,14],[R-30,25]);
        c.restore();
      }
    }
    c.save();
    c.scale(1,1.9);
    for(const side of [-1,1]) {
      for(const [x,y] of [[2.4,-7],[4.2,-4.8],[6.8,-1],[8,4]]) {
        glow(c,x*unit*side,y*unit/1.9,93,['#ff9d50ba','#ff762d45','#ffc05800']);
      }
    }
    c.restore();
    for(const r of [2,4,6,8,9.5]) {
      ring(r,14,'#171525');ring(r,10,'#bb8040');ring(r,7,'#63412b');ring(r+.059,1.6,'#ffd584');
      for(let i=0;i<24*r;i++) {
        const a=i*TAU/(24*r);
        c.fillStyle='#efc583';c.beginPath();
        c.arc(cos(a)*r*unit,sin(a)*r*unit,1.65,0,TAU);c.fill();
      }
    }
    star(c,0,0,148,34,8,'#ffe3a0');
    for(let i=0;i<8;i++) {
      c.rotate(PI/4);
      for(const side of [-1,1]) {
        c.fillStyle=side===1?'#a96933':'#f2bf75';
        c.beginPath();c.moveTo(0,0);c.lineTo(0,-141);c.lineTo(side*12,-30);c.fill();
      }
    }
    c.resetTransform();
    c.globalCompositeOperation='overlay';noise(c,1536,1536,.26,6);
    c.globalCompositeOperation='source-over';
    c.save();c.translate(768,691);c.scale(1,.8);
    glow(c,0,0,116,['#060717ec','#0d09205c','#0c0a1e00']);c.restore();
    // Narrow broken reflections along sightlines from the lit windows and candles.
    c.globalCompositeOperation='lighter';
    for(const side of [-1,1]) for(const [x,z] of [[2.17,-7.96],[3.8,-8.65],[5.33,-6.27],[7.81,-3.76],[8.36,-1.63],[8.47,.88]]) {
      for(let i=0;i<550;i++) {
        const t=random()*.455;
        const dx=(random()+random()+random()-1.5)*.55;
        c.fillStyle='rgba(255,129,39,'+(.49*random()*(1-t*2))+')';
        c.fillRect(768+unit*(side*x*(1-t)+dx),768+unit*(z*(1-t)+10*t),random()*14+1,random()*4);
      }
    }
    const map=texture(c);
    map.minFilter=T.LinearMipmapLinearFilter;
    const floor=put(root,'Slate & brass',new T.CircleGeometry(10,96),
      new T.MeshBasicMaterial({map}),0,-.027,-3);
    floor.rotation.x=-PI/2;
  }
  paving();

  // Shared atlas. The last strip contains the halo and candle flame.
  const atlas=surface(1024,512);
  atlas.fillStyle='#fff';atlas.fillRect(0,0,1024,512);
  function tile(x,y,w,h) {
    return [(x+1)/1024,1-(y+h-1)/512,(x+w-1)/1024,1-(y+1)/512];
  }
  const flat=tile(800,300,32,32), stone=tile(0,0,256,192), glass=tile(256,0,256,512);
  const silk=tile(512,0,256,512), flare=tile(768,0,256,256), fire=tile(860,272,146,226);
  function paintAtlas(c) {
    c.save();c.beginPath();c.rect(0,0,256,192);c.clip();
    c.fillStyle='#242335';c.fillRect(0,0,256,192);
    c.beginPath();c.roundRect(3,4,249,184,13);c.fillStyle='#bcbad1';c.fill();
    c.strokeStyle='#5b5662';c.lineWidth=6;c.stroke();
    line(c,'#ffdaa2',4,[9,165],[10,16],[17,10],[230,9]);
    line(c,'#e3ecff',7,[44,10],[203,9]);
    line(c,'#625b6f',2,[200,182],[197,150],[207,138],[204,123],[218,107]);
    line(c,'#73728a',3,[5,64],[29,75],[41,69],[72,82]);
    c.globalCompositeOperation='overlay'; noise(c,256,192,.37,12);
    c.restore();
    c.save(); c.translate(256,0);
    c.fillStyle='#1c1526';c.fillRect(0,0,256,512);
    c.beginPath();c.moveTo(19,494);c.lineTo(19,200);
    c.quadraticCurveTo(19,96,128,14);c.quadraticCurveTo(237,96,237,200);
    c.lineTo(237,494);c.closePath(); c.clip();
    glow(c,128,320,340,['#fff8b0','#ffb445','#fa621a','#aa361c']);
    c.globalCompositeOperation='overlay';noise(c,256,512,.42,20);
    c.globalCompositeOperation='source-over';
    for(let i=-6;i<9;i++) for(const s of [-1,1])
      line(c,'#813012',5,[0,i*97],[256,i*97+320*s]);
    for(const x of [18,91,165,238]) line(c,'#4c2117',12,[x,495],[x,220],[128,161]);
    for(const y of [321,478]) line(c,'#552114',13,[0,y],[256,y]);
    line(c,'#542218',13,[0,240],[128,80],[256,240]);
    c.restore();
    c.clearRect(512,0,512,512);
    c.save(); c.translate(512,0);
    const hem=[[10,0],[10,408],[46,379],[128,501],[210,379],[246,408],[246,0]];
    c.beginPath();for(const p of hem)c.lineTo(...p);c.closePath();c.clip();
    c.fillStyle='#681540';c.fillRect(0,0,256,512);
    c.globalCompositeOperation='overlay';noise(c,256,512,.35,9);
    c.globalCompositeOperation='source-over';
    line(c,'#f5ad4a',10,...hem);
    for(let y=5;y<409;y+=17) for(const x of [11,245]) line(c,'#ffe5a3',4,[x-8,y],[x+8,y]);
    for(const y of [85,342]) star(c,128,y,43,15,5,'#ffbf54');
    c.beginPath();c.arc(124,212,76,-1.07,1.07,true);
    c.arc(155,212,66,1.49,-1.49); c.fillStyle='#ffbf52';c.fill();
    c.lineWidth=4;c.strokeStyle='#ffe098';c.stroke();
    for(let i=0;i<256;i++) {
      c.fillStyle='rgba(15,3,37,'+(.17+.16*cos(i*.081))+')';c.fillRect(i,0,1,512);
    }
    c.restore();
    glow(c,896,128,127,['#fff','#ffffff56','#ffffff19','#ffffff05','#ffffff00']);
    c.save();c.translate(933,386);c.scale(.58,1);
    glow(c,0,0,110,['#fff','#ffffd8','#ffcf54','#ff7c19ee','#ff501000']);c.restore();
    c.fillStyle='#fff';c.fillRect(796,296,40,40);
  }
  paintAtlas(atlas);
  const map=texture(atlas);
  const solid=new T.MeshBasicMaterial({map,vertexColors:true,side:T.DoubleSide});
  const additive=new T.MeshBasicMaterial({map,vertexColors:true,side:T.DoubleSide,transparent:true,
    blending:T.AdditiveBlending,depthWrite:false});
  additive.forceSinglePass=true;
  // Bake repeated masonry, towers and ornaments into indexed batches. Only
  // moving subassemblies keep their own transforms.
  const colors=new Map();
  function rgb(hex) {
    if(!colors.has(hex)) colors.set(hex,new T.Color(hex));
    return colors.get(hex);
  }
  const point=new T.Vector3();
  class Batch {
    xyz=[]; uv=[]; color=[]; index=[];
    vertex(p,u,v,col,k) {
      point.set(...p).applyMatrix4(matrix);
      this.xyz.push(point.x,point.y,point.z);
      this.uv.push(u,v);
      const c=rgb(col);
      // Bake candle bounce into nearby stone, once, without point lights.
      if(col===slate || col===dark || col===edge) {
        const x=Math.abs(point.x), z=point.z+3;
        const r=hypot(x,z);
        const warm=clamp((r-7)*.75)*clamp((11.8-r)*.76)*clamp(1-point.y*.36)
          *(.25+.57*sin(1.65*x+.8)**2)*clamp(1-(point.z+4)*.29);
        const rim=clamp((point.y-3)*.32);
        this.color.push(c.r*k+.58*warm,c.g*k+.119*warm+.036*rim,c.b*k+.104*rim);
      } else this.color.push(c.r*k,c.g*k,c.b*k);
    }
    face(a,b,c,d,col,shade=1,uv=flat) {
      const n=this.xyz.length/3, [l,t,r,h]=uv;
      this.vertex(a,l,t,col,shade);this.vertex(b,r,t,col,shade);
      this.vertex(c,r,h,col,shade);this.vertex(d,l,h,col,shade);
      this.index.push(n,n+1,n+2,n,n+2,n+3);
    }
    build(name,mat=solid,parent=root) {
      const g=new T.BufferGeometry();
      for(const [key,values,count] of [['position',this.xyz,3],['color',this.color,3],['uv',this.uv,2]])
        g.setAttribute(key,new T.Float32BufferAttribute(values,count));
      g.setIndex(this.index);
      return put(parent,name,g,mat);
    }
  }
  const fixed=new Batch(), lights=new Batch(), cloth=new Batch(), flames=new Batch();
  let matrix=new T.Matrix4(), batch=fixed;
  function at(x,y,z,ry,fn,rz=0,rx=0) {
    const old=matrix;
    matrix=old.clone().multiply(new T.Matrix4().makeRotationFromEuler(
      new T.Euler(rx,ry,rz,'YXZ')).setPosition(x,y,z));
    fn();
    matrix=old;
  }
  function panel(target,x,y,z,w,h,uv,col=0xffffff,k=1) {
    target.face([x-w/2,y-h/2,z],[x+w/2,y-h/2,z],[x+w/2,y+h/2,z],[x-w/2,y+h/2,z],col,k,uv);
  }
  const slate=0x767798, dark=0x3c3c5c, edge=0xacc3e8, gold=0xe7a04d;
  function block(x,y,z,w,h,d,col=slate,uv=stone) {
    const a=x-w/2,b=x+w/2,l=y-h/2,t=y+h/2,j=z-d/2,k=z+d/2;
    const shade=uv===stone ? .56+random()*.64 : 1;
    panel(batch,x,y,k,w,h,uv,col,shade);
    batch.face([a,t,k],[b,t,k],[b,t,j],[a,t,j],edge,shade*1.2,uv);
    for(const [side,light] of [[a,.48],[b,.66]])
      batch.face([side,l,j],[side,l,k],[side,t,k],[side,t,j],col,light,uv);
    batch.face([a,l,k],[b,l,k],[b,l,j],[a,l,j],col,.24,uv);
    batch.face([a,l,j],[b,l,j],[b,t,j],[a,t,j],col,.42,uv);
  }
  function drum(x,y,z,r,R,h,col,n=10,uv=flat,cap=true) {
    const p=(i,top)=>[x+(top?R:r)*sin(TAU*i/n),y+(top?h:0),z+(top?R:r)*cos(TAU*i/n)];
    for(let i=0;i<n;i++) {
      const a=(i+.5)*TAU/n;
      const k=col===gold ? .23+.48*cos(a)**2+1.8*cos(3*a+.7)**12:.32+.52*Math.max(0,cos(a-.6));
      batch.face(p(i,0),p(i+1,0),p(i+1,1),p(i,1),col,k,uv);
      if(cap && R>0 && (uv!==stone || R>r)) {
        const base=batch.xyz.length/3;
        batch.vertex([x,y+h,z],flat[0],flat[1],col,1.24);
        batch.index.push(base-2,base-1,base);
      }
    }
  }
  function orb(x,y,z,r,col,n=10) {
    for(let i=-3;i<3;i++) {
      const a=i*PI/6,b=a+PI/6;
      drum(x,y+r*sin(a),z,r*cos(a),r*cos(b),r*(sin(b)-sin(a)),col,n,flat,false);
    }
  }
  function hoop(x,y,z,r,t,col,start=0,end=TAU,n=32) {
    const p=(i,s)=>[x+sin(start+(end-start)*i/n)*(r+s*t),y+cos(start+(end-start)*i/n)*(r+s*t),z];
    for(let i=0;i<n;i++) {
      batch.face(p(i,-1),p(i+1,-1),p(i+1,1),p(i,1),col,.58+1.47*cos(i*TAU*2/n)**6);
    }
  }
  function pinnacle(x,y,z,s) {
    drum(x,y,z,.25*s,.17*s,.44*s,slate,6,stone);
    drum(x,y+.4*s,z,.3*s,.28*s,.09*s,edge,6);
    drum(x,y+.49*s,z,.27*s,.025*s,.58*s,dark,6);
    drum(x,y+1.07*s,z,.084*s,0,.22*s,edge,6);
  }
  // Two ranks of pointed voussoirs around a genuinely open arch.
  function arch(x,z,r,spring,rise,t) {
    const count=r>1.5?10:6;
    for(const sign of [-1,1]) {
      function corner(i,offset,depth) {
        const q=i/count;
        return [x+sign*(r+offset)*(1-.1*q-.9*q*q),spring+(rise+offset)*q,z+depth];
      }
      for(let i=0;i<count;i++) {
        const j=i+.974;
        batch.face(corner(i,0,0),corner(j,0,0),corner(j,t,0),corner(i,t,0),slate,.86+random()*.5,stone);
        batch.face(corner(i,0,0),corner(j,0,0),corner(j,0,-.43),corner(i,0,-.43),dark,.74,stone);
        batch.face(corner(i,t,0),corner(j,t,0),corner(j,t,-.42),corner(i,t,-.42),edge,.84,stone);
        batch.face(corner(i,t,.01),corner(j,t,.01),corner(j,t+.064,.01),corner(i,t+.064,.01),edge);
        batch.face(corner(i,0,.01),corner(j,0,.01),corner(j,.043,.01),corner(i,.043,.01),0xb58a6b);
      }
    }
  }
  function lancet(x,y,z,w,h) {
    panel(fixed,x,y,z,w,h,glass,0xffe5ad,.87);
    block(x,y-h/2,z,w+.21,.18,.29,slate);
    panel(lights,x,y,z+.09,w*2.6,h*1.5,flare,0xff801e,.47);
  }
  function tower(x,z,r,h,far=false) {
    const side=far?0x384575:slate;
    if(far) {
      drum(x,-.6,z,r,r,h+.6,side,8);
    } else {
      const rows=Math.ceil(h/.58);
      for(let i=0;i<rows;i++)drum(x,h*i/rows,z,r,r,h/rows,side,10,stone);
    }
    drum(x,h*.67,z,r*1.1,r*1.17,.2,side);
    for(let i=-1;i<2;i++)
      at(x,h*.83,z,i*.77,()=>panel(fixed,0,0,r+.012,.47*r,Math.min(h*.19,1.65),glass,
        far?0xffb895:0xffefbc,far?.52:1));
    drum(x,h-.22,z,r,1.27*r,.24,side);
    for(let i=0;i<5;i++) {
      const u=1-i/5;
      drum(x+i*.055,h+i*.61*r,z,1.36*r*u,1.05*r*(u-.18),.69*r,
        far?0x2e3760:0x634886,10,stone);
      drum(x+i*.046,h+i*.61*r,z,1.38*r*u,1.35*r*u,.06*r,far?0x384673:0x907aae);
    }
    drum(x+.2,h+3*r,z,.072,0,.65,far?0x5f80a1:gold,6);
  }
  for(let i=-14;i<=14;i++) {
    if(Math.abs(i)<2 || i===3)continue;
    const z=-23-random()*10, radius=.85+random()*.95, height=6.3+random()*5.5;
    const belowMoon=Math.abs(i*2.85/(7-z)-.443)<.14;
    tower(i*2.85,z,radius,belowMoon?Math.min(5.9,height):height,true);
  }
  for(const s of [-1,1]) {
    tower(s*11.5,-11,1.05,6.2);
    tower(s*12.7,-4.3,1.02,5.5);
    tower(s*13.1,1,.81,4.4);
  }
  // The north portal and concentric stairs, centred on (0, -3).
  arch(0,-12.25,2.28,3.8,2.52,.41);
  arch(0,-12.65,2.09,3.78,2.18,.19);
  at(0,6.44,-12.18,0,()=>block(0,0,0,.53,.53,.44,slate),PI/4);
  pinnacle(0,6.61,-12.44,.66);
  for(let i=0;i<4;i++) block(0,.071+i*.152,-11.21-i*.43,4.7-i*.14,.152,.46,slate);
  for(const sign of [-1,1]) {
    for(let i=1;i<=4;i++) {
      const a=sign*i*PI/12;
      at(9.89*sin(a),0,-3-9.89*cos(a),-a,()=>{
        for(let j=0;j<10;j++) block(0,.275+j*.55,0,.69,.55,.85,j%3===1?0x9796a8:slate);
        for(const y of [.19,.64,3.7,5.36]) block(0,y,0,.93,.31,1.02,slate);
        pinnacle(0,5.5,0,1.09);
        for(let j=0;j<3;j++) block(0,.16+j*.3,.57-j*.14,1.07-j*.16,.31,.55,dark);
      });
      if(i<4) {
        const angle=a+sign*PI/24;
        at(9.86*sin(angle),0,-3-9.86*cos(angle),-angle,()=>{
          for(let row=0;row<10;row++) for(let col=0;col<3;col++)
            block((col-1)*.89,.278+row*.554,-.25,.89,.554,.42,dark);
          arch(0,.35,.96,3.46,1.71,.26);
          lancet(0,2.64,.035,1.55,3.57);
          pinnacle(0,5.46,0,.68);
        });
      }
    }
    for(let i=0;i<6;i++) {
      const a=sign*(PI/3+(i+.5)*PI/18);
      at(9.9*sin(a),0,-3-9.9*cos(a),-a,()=>{
        for(let j=0;j<3;j++)block(0,.24+j*.48,0,1.76,.48,.44,dark);
        block(0,1.47,0,1.76,.17,.59,slate);
        if(i%2===0)pinnacle(0,1.53,0,.82);
      });
    }
  }

  // Brass observatory. The platform is raised behind the east arcade.
  at(6.35,.78,-22.7,-.12,()=>{
    for(let j=0;j<11;j++) drum(0,j*.61,0,2.52,2.52,.61,slate,16,stone);
    for(let i=-2;i<=2;i++)at(0,0,0,i*.56,()=>lancet(0,5.44,2.55,.91,1.86));
    drum(0,6.65,0,2.74,2.77,.38,slate,16,stone);
    drum(0,7,0,2.71,2.68,.12,gold,24);
    for(let i=0;i<10;i++) at(0,7.1,0,i*PI/10,()=>hoop(0,0,0,2.57,.041,gold,-PI/2,PI/2,20));
    at(0,7.97,0,0,()=>hoop(0,0,0,2.43,.05,gold),0,PI/2);
    orb(0,9.71,0,.13,gold);
    drum(0,7.13,0,.39,.19,1.04,gold);
    at(0,8.12,0,0,()=>{
      drum(0,-.63,0,.24,.4,4.7,0xc37639,12);
      for(const y of [-.6,0,.28,1.53,2.98,3.78,4.04])
        drum(0,y,0,.32+.045*y,.32+.045*y,.116,gold,12);
      drum(0,4.16,0,.39,.39,.035,0x468fc1,12);
    },-.84,.28);
    panel(lights,0,7.46,1.82,5.5,2.55,flare,0xff8d32,1.31);
  });
  const rings=[];
  for(const s of [-1,1]) {
    // Cloth has a pinned top edge. Keep the hem and embroidery in the same mesh.
    at(s*4.6,5.14,-10.32,-s*.48,()=>{
      at(0,0,0,0,()=>drum(0,-1.12,0,.055,.055,2.24,gold,8),PI/2);
      for(const side of [-1,1])orb(side*1.13,0,0,.102,gold,6);
      for(let i=0;i<16;i++) {
        const a=i/16,b=(i+1)/16;
        const p=(side,q)=>[side*.854,-q*3.88,0];
        cloth.face(p(-1,b),p(1,b),p(1,a),p(-1,a),0xffffff,1,
          [silk[0],silk[3]-b*(silk[3]-silk[1]),silk[2],silk[3]-a*(silk[3]-silk[1])]);
      }
    });
    const x=s*6.19,z=-8.06;
    drum(x,0,z,.64,.57,.16,gold,16);
    drum(x,.16,z,.44,.13,.44,gold);
    orb(x,.61,z,.18,gold);
    drum(x,.72,z,.08,.08,1.77,gold,6);
    orb(x,1.6,z,.32,gold);
    hoop(x,1.6,z,.81,.038,gold);
    at(x,1.6,z,0,()=>hoop(0,0,0,.86,.043,gold),0,1.39);
    for(const period of [40,65]) {
      batch=new Batch();
      at(0,0,0,period===40?.74:-.55,()=>hoop(0,0,0,period===40?.74:.64,.037,gold),0,.37);
      const ring=batch.build('Armillary '+period);
      ring.position.set(x,1.6,z);
      rings.push({ring,period,axis:new T.Vector3(.44*s,period===40?.8:-.5,.7).normalize()});
    }
    batch=fixed;
    for(const [x,z,scale] of [[2.17,-10.96,.72],[5.33,-9.27,.77],[7.81,-6.76,.96],[8.36,-4.63,1],[8.47,-2.12,1]]) {
      at(s*x,0,z,-s*.36,()=>{
        block(0,.12,0,1,.25,.6,slate);
        for(let i=-1;i<=1;i++) {
          const h=scale*(i===0?1.05:.53+random()*.28);
          const u=i*.313;
          drum(u,.24,0,.159,.126,h,0xffc575,8);
          drum(u,.24+h,0,.135,.115,.053,0xffefbd,8);
          for(let k=-1;k<=1;k++) {
            const length=random()*.24;
            drum(u+.078*k,.25+h-length,.109,.036,.031,length,0xffdd93,5);
          }
          panel(flames,u,h+.451,0,.17,.38,fire);
          panel(flames,u,h+.455,.02,1.65,1.65,flare,0xff7218,.8);
        }
        panel(lights,0,.58,.12,2.65,2.4,flare,0xff801a,.62);
      });
    }
  }
  // An owl on a corbel at the left of the portal, within the portrait frustum.
  const perch=[-2.98,3.21,-11.33];
  at(...perch,0,()=>{
    block(0,-.1,-.11,1.37,.22,1.2);
    drum(0,-.79,0,.06,.45,.6,slate,7,stone);
    drum(0,0,0,.25,.46,.73,0x986849,10,stone);
    for(const side of [-1,1]) {
      drum(side*.34,.03,.05,.04,.19,.65,0x705042,8,stone);
      for(let j=0;j<3;j++)orb(side*(.1+j*.075),.034,.24,.053,gold,5);
    }
    for(let i=0;i<4;i++)for(let j=-1;j<=1;j++)
      drum(.145*j,.09+i*.122,.265+.03*i,.014,.086,.142,0xd6bb94,5);
  });
  batch=new Batch();
  orb(0,0,0,.468,0x9e8174);
  for(const side of [-1,1]) {
    drum(side*.31,.22,0,.18,.012,.32,0x896555,6);
    orb(side*.206,0,.316,.244,0xffe1b6);
    orb(side*.206,.007,.49,.157,0xffb31a);
    orb(side*.2,.019,.6,.095,0x201125,8);
    orb(side*.2-.028,.055,.682,.026,0xffffff,5);
  }
  drum(0,-.283,.53,.004,.092,.213,gold,5);
  const owl=batch.build('Owl head');
  owl.position.set(perch[0],perch[1]+.857,perch[2]);
  fixed.build('Academy');
  lights.build('Window light',additive);
  const clothMaterial=solid.clone();
  clothMaterial.alphaTest=.45;
  const banners=cloth.build('Banners',clothMaterial);
  const firelight=flames.build('Flames',additive);

  // Two independent, seamless ribbons follow the outside of the floor.
  const mist=surface(512,128);
  mist.fillStyle='#777';mist.fillRect(0,0,512,128);
  noise(mist,512,128,.91,28);
  const mistImage=mist.getImageData(0,0,512,128);
  for(let p=0;p<mistImage.data.length;p+=4) {
    const x=p/4%512,y=Math.floor(p/2048)/128;
    const vapour=clamp((mistImage.data[p]-55)/150);
    const fade=clamp(Math.min(x,511-x)/32)*sin(y*PI)**1.55;
    mistImage.data.set([48,205,219,228*fade*vapour*vapour],p);
  }
  mist.putImageData(mistImage,0,0);
  const veils=[8.7,9.24].map((r,i)=>{
    const t=texture(mist);t.wrapS=T.RepeatWrapping;t.repeat.x=5+i;
    const mat=new T.MeshBasicMaterial({map:t,depthWrite:false,transparent:true,
      side:T.BackSide,blending:T.AdditiveBlending});
    return put(root,'Mist '+i,new T.CylinderGeometry(r,r,1.89,64,1,true,PI/2,PI),mat,0,.48,-3);
  });

  // Ground lighting is evaluated on the floor itself. The two projectile
  // slots cover the maximum overlap at 650 ms cooldown and 950 ms flight.
  const balls=[new T.Vector2(),new T.Vector2()];
  const radiance=new Batch();
  panel(radiance,0,0,0,1.64,1.64,flare);
  const glows=balls.map((_,i)=>radiance.build('Spell light '+i,additive.clone()));
  const pulse=new T.Vector4(), guard=new T.Vector2();
  const floor=root.getObjectByName('Slate & brass');
  floor.material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{
      balls:{value:balls}, pulse:{value:pulse}, guard:{value:guard}
    });
    shader.fragmentShader=`
      uniform vec2 balls[2];
      uniform vec4 pulse;
      uniform vec2 guard;
      float softBand(float d, float w) { return 1.0-smoothstep(0.0,w,abs(d)); }
      vec3 magic(vec2 p) {
        vec3 light=vec3(0.0);
        if(balls[0].y==0.0 && guard.x==0.0 && all(equal(pulse,vec4(0.0)))) return light;
        vec3 orange=vec3(1.0,.21,.018), violet=vec3(.59,.16,1.0);
        vec3 blue=vec3(.035,.49,1.0);
        for(int i=0;i<2;i++){
          if(balls[i].y==0.0) continue;
          vec2 q=p-vec2(0.,balls[i].x);
          float spot=exp(-dot(q,q)*1.35);
          if(balls[i].y==1.) light+=orange*.88*spot;
          else{
            float t=q.y+.45;
            float branch=abs(p.x)-.55*t-.075*sin(9.*p.y)-.04*sin(21.*p.y);
            float fork=softBand(branch,.088)+.72*softBand(branch+.54*t-.3,.052);
            light+=violet*(.74*spot+fork*smoothstep(0.,.35,t)*(1.-smoothstep(.38,2.1,t)));
          }
        }
        float r=length(p-vec2(0.,-4.));
        if(pulse.x>0.){
          vec2 tile=p+vec2(0.,3.);
          float seam=min(abs(fract(length(tile)+.5)-.5),abs(sin(12.*atan(tile.x,tile.y)))*.14);
          light+=orange*pulse.x*exp(-r*r*.39)*(.19+softBand(seam,.055));
        }
        if(pulse.y>0.) light+=violet*pulse.y*exp(-r*r*.68);
        if(guard.x==0.0 && pulse.z==0.0 && pulse.w==0.0) return light;
        float dist=length(p-vec2(0.,5.));
        float arc=dist+.08*cos(p.x*4.);
        light+=blue*guard.x*(softBand(arc-5.28,.145)+.23*softBand(arc-5.28,.61));
        if(pulse.z>0.){
          float radius=guard.y>.5 ? 5.65 : 9.0*pulse.z;
          light+=blue*sin(3.141593*pulse.z)*(.85*softBand(dist-radius,.38)+.23*softBand(dist-radius,1.0));
        }
        if(pulse.w>0.){
          float d=dist-(guard.y>.5 ? 5.65 : 7.7-3.25*pulse.w);
          light+=vec3(.015,1.,.41)*sin(3.141593*pulse.w)*
                 (softBand(d,.18)+.46*softBand(d,.89)+.26*softBand(d+.42,.09));
        }
        return light;
      }
    `+shader.fragmentShader.replace('#include <map_fragment>',`
      // The camera is fixed. A small negative mip bias keeps the brass
      // legible at a grazing angle without multisample anisotropic filtering.
      diffuseColor *= texture2D(map, vMapUv, -1.5);
      diffuseColor.rgb+=magic(vec2(vMapUv.x-.5,.5-vMapUv.y)*20.0-vec2(0.,3.));
    `);
  };

  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  const bannerPos=banners.geometry.attributes.position;
  const flamePos=firelight.geometry.attributes.position;
  const flameColor=firelight.geometry.attributes.color;
  const rest=attr=>new Float32Array(attr.array);
  const fabric=rest(bannerPos), wick=rest(flamePos), halo=rest(flameColor);
  let lastBackground=-1;
  function background(ms) {
    if(ms===lastBackground)return;
    lastBackground=ms;
    const time=ms/1000;
    for(let i=0;i<bannerPos.count;i++) {
      const k=3*i, u=clamp((5.14-fabric[k+1])/3.88);
      const sign=Math.sign(fabric[k]);
      const a=u*.14*sin(TAU*(time/(sign>0?4.8:5.6)-u)+sign);
      bannerPos.setXYZ(i,fabric[k]-sign*.4*a,fabric[k+1],fabric[k+2]+.9*a);
    }
    bannerPos.needsUpdate=true;
    // Each candle is a flame quad followed by its glow quad.
    for(let i=0;i<flamePos.count;i+=8) {
      const phase=.9*sin(3.8*time+i*.413)+.1*sin(8.7*time+i);
      for(let j=0;j<4;j++) {
        const top=i+j;
        flamePos.setY(top,wick[3*top+1]+(j>=2 ? .38*.08*phase : 0));
        const k=3*(top+4), gain=1+.05*phase;
        flameColor.setXYZ(top+4,halo[k]*gain,halo[k+1]*gain,halo[k+2]*gain);
      }
    }
    flamePos.needsUpdate=flameColor.needsUpdate=true;
    for(const {ring,period,axis} of rings)ring.quaternion.setFromAxisAngle(axis,time*TAU/period);
    veils[0].material.map.offset.x=time/34;
    veils[1].material.map.offset.x=-time/43;
  }
  const smooth=q=>q*q*(3-2*q);
  let turn, previous, target, burn, spark, wave, heal;
  function clear() {
    turn=burn=spark=wave=heal=-Infinity;
    previous=target=0;
  }
  clear();
  function yaw(ms) {
    const age=ms-turn;
    if(age<=220) return previous+(target-previous)*smooth(clamp(age/220));
    return target*(1-smooth(clamp((age-370)/520)));
  }
  function cast(key,time) {
    previous=yaw(time);
    target=key==='circle'||key==='v' ? .23 : PI/6;
    turn=time;
    if(key==='v') heal=time;
  }
  function impact(shot,time,blocked) {
    if(shot.hostile) {
      if(blocked)wave=time;
    } else if(shot.color===0xff672b) burn=time;
    else spark=time;
  }
  function update(state,camera,flight) {
    const now=state.time, still=reduced.matches;
    background(still?0:now);
    // Keep the moon above a clear section of roof, away from the HUD.
    moon.position.set(camera.aspect<1 ? 5.2 : 18.6,camera.aspect<1 ? 17.75 : 16.35,-35);
    owl.rotation.y=.12+(still?0:yaw(now));
    let i=0;
    for(const shot of state.shots) {
      if(shot.hostile || i>=balls.length) continue;
      const travel=(now-shot.start)/flight;
      const z=5-9*travel;
      glows[i].visible=true;
      glows[i].position.set(0,1.8-.2*travel,z);
      glows[i].material.color.setHex(shot.color);
      balls[i++].set(z,shot.color===0xff672b?1:2);
    }
    while(i<balls.length) {
      glows[i].visible=false;
      balls[i++].set(0,0);
    }
    function progress(start,duration) {
      const age=now-start;
      return age>=duration?0:age/duration;
    }
    pulse.set(clamp(1-(now-burn)/430),sin(PI*progress(spark,320)),
      progress(wave,still?340:840),progress(heal,still?340:600));
    guard.set(now<state.shield?1:0,still?1:0);
  }
  return {cast,impact,clear,update};
}
