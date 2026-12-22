"""
วาดภาพท่ามือลายเส้นแบบลวดทองเหลือง จากข้อต่อที่กำหนดเองในไฟล์นี้
รวมรูปนิ้วเป็นเงาเดียว ลบเหลี่ยม แล้วแปลงเป็นเส้นโค้งสองเส้นจากข้อมือซ้ายและขวาขึ้นไปพบกันที่ยอด
ทุกท่ามีจำนวนจุดเท่ากัน เส้นจึงดัดจากท่าหนึ่งไปอีกท่าได้
ใช้: pip install shapely numpy && python3 tools/wire.py > src/ui/wires.ts
"""
import json
import numpy as np
from shapely.geometry import LineString, MultiPoint, Point, Polygon, box
from shapely.ops import unary_union
def cap(pts):
    """นิ้ว: วงกลมต่อเนื่องที่รัศมีค่อย ๆ เล็กลง"""
    out=[]
    for (x0,y0,r0),(x1,y1,r1) in zip(pts,pts[1:]):
        out.append(MultiPoint([]).union(unary_union([Point(x0,y0).buffer(r0,32),Point(x1,y1).buffer(r1,32)])).convex_hull)
    return unary_union(out)
def soft(g,web=2.6,tip=1.5):
    low=g.intersection(box(-20,78,120,160)); low=low.buffer(16,64).buffer(-16,64)
    return unary_union([g,low]).buffer(web,32).buffer(-web-tip,32).buffer(tip,32)
def smooth(p,n,closed=False,w=7,flat=False):
    """จุดห่างเท่ากัน → เกลี่ย → Catmull-Rom เป็น cubic bezier"""
    L=LineString(p); m=600; q=np.array([L.interpolate(i/m,normalized=True).coords[0] for i in range(m+1)])
    k=np.hanning(2*w+1); k/=k.sum(); pad=np.vstack([2*q[0]-q[w:0:-1],q,2*q[-1]-q[-2:-w-2:-1]]); q2=np.stack([np.convolve(pad[:,i],k,'valid') for i in (0,1)],1); q2[0],q2[-1]=q[0],q[-1]
    # เก็บจุดถี่ตรงโค้งแคบ ห่างตรงเส้นตรง
    d=np.gradient(q2,axis=0); a=np.unwrap(np.arctan2(d[:,1],d[:,0])); cost=np.abs(np.gradient(a))+0.012; c=np.concatenate([[0],np.cumsum((cost[1:]+cost[:-1])/2)]); idx=np.interp(np.linspace(0,c[-1],n),c,np.arange(m+1))
    P=np.stack([np.interp(idx,np.arange(m+1),q2[:,i]) for i in (0,1)],1)
    s=f'M{P[0][0]:.1f} {P[0][1]:.1f}'
    seg=np.linalg.norm(np.diff(P,axis=0),axis=1)
    T=np.zeros_like(P); T[1:-1]=(P[2:]-P[:-2]); T/=np.maximum(np.linalg.norm(T,axis=1,keepdims=True),1e-6); T[0]=(P[1]-P[0])/seg[0]; T[-1]=(P[-1]-P[-2])/seg[-1]
    if flat: T[-1]=[np.sign(P[-1][0]-P[-3][0]),0]
    for i in range(len(P)-1):
        h=seg[i]/3*1.04; a=P[i]+T[i]*h; b=P[i+1]-T[i+1]*h; s+=f'C{a[0]:.1f} {a[1]:.1f} {b[0]:.1f} {b[1]:.1f} {P[i+1][0]:.1f} {P[i+1][1]:.1f}'
    return s
N=30
def outline(shape,wrist,top,n=N):
    """ตัดที่ข้อมือ แล้วแบ่งเป็นสองเส้นจากข้อมือซ้ายและขวาขึ้นไปพบกันที่ยอด"""
    c=np.array(shape.exterior.coords)[:-1]
    keep=c[:,1]<wrist
    i0=[i for i in range(len(c)) if keep[i] and not keep[i-1]][0]; c=np.roll(c,-i0,axis=0); c=c[:int(sum(keep))]
    if c[0][0]>c[-1][0]: c=c[::-1]
    t=int(np.argmin(np.hypot(c[:,0]-top[0],c[:,1]-top[1])))
    return [smooth(c[:t+1],n,flat=True),smooth(c[t:][::-1],n,flat=True)]
palm=lambda ks,w=((39,112),(63,112)): Polygon([w[0],(33,92),*ks,(70,88),w[1]]).buffer(3.4,32)
wrist=Polygon([(36.5,100),(66,100),(64.5,146),(38,146)]).buffer(1.5)
I0,M0,R0,P0=(35,68,7),(46.5,64,7),(58,66,6.8),(68,73,6.2)
base=[palm([(34,72),(46,66),(58,68),(68,76)]),wrist]
thumb_out=cap([(41,101,9),(27,87,6.8),(16,75,5.6),(8.5,64,4.6)])
idx=cap([I0,(30.5,44,5.7),(28.3,32,5.2),(26.6,21,4.5)]); mid=cap([M0,(46.5,37,5.9),(46.7,24,5.4),(47,12.5,4.7)])
ring=cap([R0,(62.5,41,5.6),(64.5,29,5.1),(66.3,18.5,4.4)]); pky=cap([P0,(75.5,54,4.9),(79,44,4.5),(82,35.5,3.9)])
H={}
H['open']=dict(paths=outline(soft(unary_union([*base,thumb_out,idx,mid,ring,pky])),124,(47,7.8),N),inner=[])
def arc(g,a,b,n=14):
    c=np.array(g.exterior.coords)[:-1]; i=int(np.argmin(np.hypot(*(c-a).T))); c=np.roll(c,-i,axis=0); j=int(np.argmin(np.hypot(*(c-b).T)))
    p=c[:j+1]; q=np.vstack([c[j:],c[:1]])[::-1]; return smooth(p if LineString(p).length>LineString(q).length else q,n,w=4)
def curl(x,y,r,l): return cap([(x,y,r),(x+.3,y+l,r*.96)])
f=[curl(36.5,62,6.6,17),curl(48.5,59.5,6.8,19),curl(60,61,6.6,18),curl(70.3,65,5.9,14)]
fist=soft(unary_union([palm([(34,72),(46,68),(58,68),(68,74)]),wrist,*f,cap([(41,103,8.5),(31.5,90,7.4),(33,82,6.6)])]),1.4,1.2)
th=soft(cap([(30.5,92,6.4),(37.5,83.6,6.0),(53,87.8,5.0)]),6,1)
H['fist']=dict(paths=outline(fist,124,(48.5,52.7),N),inner=[smooth([(42.6,60.5),(42.7,68),(42.4,74.6)],4),smooth([(54.3,59.5),(54.5,69),(54.3,79)],4),smooth([(65.4,62.5),(65.6,71),(65.2,79.5)],4),arc(th,(27.4,97),(42,92.4))])
two=soft(unary_union([palm([(34,72),(46,66),(58,68),(68,74)]),wrist,cap([I0,(30,44,5.7),(26.8,32,5.2),(24,20.5,4.5)]),cap([M0,(50.5,37,5.9),(53,24,5.4),(55.2,12.5,4.7)]),curl(60.3,65,6.5,15),curl(70.3,69,5.8,12),cap([(41,103,8.5),(31.5,91,7.2),(33,84,6.4)])]),1.6,1.2)
H['two']=dict(paths=outline(two,124,(55.8,7.9),N),inner=[smooth([(65.5,67),(65.7,74),(65.3,81.5)],4),smooth([(54.2,72),(54.3,77),(53.8,81)],4),arc(soft(cap([(30.5,93.5,6.4),(38,85.6,6.0),(56.5,89.4,5.0)]),6,1),(27.4,98),(43,94.4))])
# จีบ: ปลายโป้งชนปลายชี้ อีกสามนิ้วคลายขึ้น
o=unary_union([palm([(35,74),(46,67),(58,68),(68,76)]),wrist,cap([M0,(47.5,39,5.9),(49.5,27,5.4),(52.5,16.5,4.7)]),cap([R0,(63,43,5.6),(66.3,32,5.1),(70,22.5,4.4)]),cap([P0,(76,56,4.9),(80.5,47,4.5),(85,39.5,3.9)]),
 cap([(36.5,71,6.9),(27,54,5.7),(17,52,5.1),(10.5,59.5,4.4)]),cap([(42,102,9),(27.5,90,6.8),(16.5,78,5.6),(9.6,66.6,4.5)])])
s=soft(o,1.6,1.2); hole=[np.array(r.coords) for r in s.interiors]
H['pinch']=dict(paths=outline(Polygon(s.exterior),124,(53.2,12),N),inner=[smooth(np.vstack([h,h[:1]]),16) for h in hole if Polygon(h).area>8]+[smooth([(6.6,62.2),(9.2,63.4),(12.6,63.2)],3)])

# แตะจอ: ชูนิ้วเดียว
tap=soft(unary_union([palm([(34,72),(46,68),(58,68),(68,74)]),wrist,cap([I0,(33.5,44,5.7),(33.6,32,5.2),(33.6,20,4.5)]),curl(48.5,63.5,6.8,15),curl(60,65,6.6,15),curl(70.3,69,5.8,12),cap([(41,103,8.5),(31.5,91,7.2),(33,84,6.4)])]),1.5,1.2)
H['tap']=dict(paths=outline(tap,124,(33.6,15.5)),inner=[smooth([(54.3,65),(54.5,72),(54.2,80)],4),smooth([(65.5,67),(65.7,74),(65.3,81.5)],4),arc(soft(cap([(30.5,93.5,6.4),(38,85.6,6.0),(56.5,89.4,5.0)]),6,1),(27.4,98),(43,94.4))])
# ถ่างสองนิ้วบนจอ: โป้งกับชี้
spread=soft(unary_union([palm([(34,72),(46,68),(58,68),(68,74)]),wrist,cap([I0,(29,45,5.7),(25.4,33.5,5.2),(22,22.5,4.5)]),curl(48.5,63.5,6.8,15),curl(60,65,6.6,15),curl(70.3,69,5.8,12),thumb_out]),1.5,1.2)
H['spread']=dict(paths=outline(spread,124,(20.7,18.2)),inner=[smooth([(42.6,66),(42.8,72),(42.4,79)],4),smooth([(54.3,65),(54.5,72),(54.2,80)],4),smooth([(65.5,67),(65.7,74),(65.3,81.5)],4)])
def halves(g,bottom,top):
    """รูปปิด: เริ่มกลางล่าง แยกซ้ายขวาไปพบกันที่กลางบน"""
    c=np.array(g.exterior.coords)[:-1]; i=int(np.argmin(np.hypot(*(c-bottom).T))); c=np.roll(c,-i,axis=0); j=int(np.argmin(np.hypot(*(c-top).T)))
    a,b=c[:j+1],np.vstack([c[j:],c[:1]])[::-1]
    if a[:,0].mean()>b[:,0].mean(): a,b=b,a
    return [smooth(a,N,flat=True),smooth(b,N,flat=True)]
m=soft(unary_union([Point(48,56).buffer(21,64),Point(48,96).buffer(22,64)]).convex_hull,1,1)
H['mouse']=dict(paths=halves(m,(48,118),(48,35)),inner=[smooth([(48,46),(48,52),(48,59)],4),smooth([(48,35),(47.6,26),(52,19),(59.5,15.5),(66,10),(67,4)],8)])
k=box(24,66,72,114).buffer(6,32)
H['key']=dict(paths=halves(k,(48,120),(48,60)),inner=[smooth([(56.5,82),(53.5,78.4),(48,77.2),(42.8,79.2),(41.4,83.6),(44.4,87.6),(48.6,89.6),(53.4,91.8),(56,96),(54,101),(48.4,103),(42.6,101.6),(39.6,97.6)],12)])
# ลูกแก้วที่ห้อยจากปลายนิ้วในท่าหยิบ ตะขอแบบเดียวกับบนต้น
bauble=[smooth([(7.4,64.5),(5.2,68.6),(0.6,69.6),(-2.4,72.6),(-3,78.6)],6)]+halves(Point(-3,90).buffer(11.4,64),(-3,101.4),(-3,78.6))
print('// สร้างด้วย tools/wire.py อย่าแก้มือ')
print('/** เส้นรอบมือสองเส้นจากข้อมือขึ้นไปพบกันที่ยอด และเส้นด้านใน กรอบภาพ 92×128 */')
print('export interface Wire { edge: [string, string]; inner: string[] }')
print('export const WIRES = {')
for k,v in H.items(): print(f"  {k}: {{ edge: {json.dumps(v['paths'])}, inner: {json.dumps(v['inner'])} }},")
print('} satisfies Record<string, Wire>;')
print(f'export const BAUBLE = {json.dumps(bauble)};')
