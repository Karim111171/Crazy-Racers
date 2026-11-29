import numpy as np, cv2, json, subprocess, os
im=cv2.imread('/mnt/user-data/uploads/41137024-image.jpg')
hsv=cv2.cvtColor(im,cv2.COLOR_BGR2HSV)
lab=np.load('lab.npy')
holes=json.load(open('holes.json'))
road_ids=[i for i in range(1,lab.max()+1) if (lab==i).sum()>3000 and i not in (20,67)]
def cell_of(cx,cy,rad):
    ring=[]
    for a in np.linspace(0,2*np.pi,40,endpoint=False):
        x=int(cx+np.cos(a)*(rad+5)); y=int(cy+np.sin(a)*(rad+5))
        ring.append(lab[y,x])
    ring=[r for r in ring if r in road_ids]
    return max(set(ring),key=ring.count) if ring else None
res=[]
os.makedirs('crops',exist_ok=True)
for k,h in enumerate(holes):
    cx,cy,w=h['x'],h['y'],max(h['w'],h['h']); r=w//2
    cell=cell_of(cx,cy,r)
    yy,xx=np.ogrid[:im.shape[0],:im.shape[1]]
    m=((xx-cx)**2+(yy-cy)**2)<=(r-4)**2
    px=hsv[m]
    colored=px[(px[:,1]>120)&(px[:,2]>140)]
    white=px[(px[:,1]<40)&(px[:,2]>225)]
    if len(colored)>len(white) and len(colored)>0.25*len(px):
        H=int(np.median(colored[:,0]))
        kind=('Pc' if 8<=H<=20 else 'S' if 21<=H<=34 else 'bonus' if 40<=H<=75 else 'Pe' if 80<=H<=110 else 'malus' if (H<=5 or H>=170) else 'unk%d'%H)
    else: kind='cost'
    crop=im[cy-r-4:cy+r+5,cx-r-4:cx+r+5]
    g=cv2.cvtColor(crop,cv2.COLOR_BGR2GRAY)
    g=cv2.resize(g,None,fx=3,fy=3,interpolation=cv2.INTER_CUBIC)
    # binarize: dark glyph
    _,bw=cv2.threshold(g,90,255,cv2.THRESH_BINARY)
    # keep only central region to drop ring
    c=np.zeros_like(bw); cv2.circle(c,(bw.shape[1]//2,bw.shape[0]//2),int(r*3*0.8),255,-1)
    bw=np.where(c>0,bw,255).astype(np.uint8)
    bw=cv2.copyMakeBorder(bw,20,20,20,20,cv2.BORDER_CONSTANT,value=255)
    fn=f'crops/{k}.png'; cv2.imwrite(fn,bw)
    txt=''
    if kind in ('cost','bonus','malus'):
        txt=subprocess.run(['tesseract',fn,'-','--psm','10','-c','tessedit_char_whitelist=0123456789'],capture_output=True,text=True).stdout.strip()
    res.append(dict(k=k,cell=int(cell) if cell else None,kind=kind,txt=txt,x=cx,y=cy))
json.dump(res,open('classified.json','w'))
from collections import Counter
print(Counter(r['kind'] for r in res))
for r in sorted(res,key=lambda r:(r['cell'] or 0)): print(r['cell'],r['kind'],r['txt'],r['k'])
