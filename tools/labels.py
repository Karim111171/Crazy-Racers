import numpy as np, cv2, json
im=cv2.imread('/mnt/user-data/uploads/41137024-image.jpg')
hsv=cv2.cvtColor(im,cv2.COLOR_BGR2HSV)
lab=np.load('lab.npy')
Hh,S,V=hsv[...,0].astype(int),hsv[...,1].astype(int),hsv[...,2].astype(int)
sat=(S>140)&(V>150)
masks={
 'cost':(V>235)&(S<30),
 'Pc':sat&(Hh>=8)&(Hh<=20),
 'S':sat&(Hh>=22)&(Hh<=34),
 'bonus':sat&(Hh>=40)&(Hh<=75),
 'Pe':sat&(Hh>=80)&(Hh<=110),
 'malus':sat&((Hh<=4)|(Hh>=172)),
}
road_ids=[i for i in range(1,lab.max()+1) if (lab==i).sum()>3000 and i not in (20,67)]
roadmask=np.isin(lab,road_ids).astype(np.uint8)
items=[]
for kind,m in masks.items():
    m=m.astype(np.uint8)
    m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((11,11),np.uint8))
    n,l,st,ce=cv2.connectedComponentsWithStats(m)
    for i in range(1,n):
        x,y,w,h,a=st[i]
        if 34<=w<=80 and 34<=h<=80 and abs(w-h)<14:
            cx,cy=int(ce[i][0]),int(ce[i][1]); rad=max(w,h)//2+8
            ring=np.zeros(roadmask.shape,np.uint8); cv2.circle(ring,(cx,cy),rad,1,6)
            frac=(roadmask&ring).sum()/ring.sum()
            if frac>0.55:
                items.append(dict(kind=kind,x=cx,y=cy,w=int(w),h=int(h),frac=round(float(frac),2)))
from collections import Counter
print(len(items),Counter(i['kind'] for i in items))
json.dump(items,open('items.json','w'))
out=im.copy()
colr={'cost':(0,0,0),'Pc':(0,120,255),'S':(0,255,255),'bonus':(0,200,0),'Pe':(255,200,0),'malus':(0,0,255)}
for i,it in enumerate(items):
    cv2.circle(out,(it['x'],it['y']),it['w']//2+6,colr[it['kind']],4)
cv2.imwrite('labels.jpg',cv2.resize(out,None,fx=0.5,fy=0.5))
