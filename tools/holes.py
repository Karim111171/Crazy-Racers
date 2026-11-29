import numpy as np, cv2, json
im=cv2.imread('/mnt/user-data/uploads/41137024-image.jpg')
lab=np.load('lab.npy')
road_ids=[i for i in range(1,lab.max()+1) if (lab==i).sum()>3000 and i not in (20,67)]
roadmask=np.isin(lab,road_ids).astype(np.uint8)
# fill tiny gaps (anti-aliased rim) then find holes
non=(1-roadmask).astype(np.uint8)
n,l,st,ce=cv2.connectedComponentsWithStats(non,connectivity=8)
items=[]
for i in range(1,n):
    x,y,w,h,a=st[i]
    if 34<=w<=90 and 34<=h<=90 and abs(w-h)<16:
        cx,cy=int(ce[i][0]),int(ce[i][1]); rad=max(w,h)//2+6
        ring=np.zeros(roadmask.shape,np.uint8); cv2.circle(ring,(cx,cy),rad,1,5)
        frac=(roadmask&ring).sum()/ring.sum()
        if frac>0.5:
            items.append(dict(x=cx,y=cy,w=int(w),h=int(h),frac=round(float(frac),2)))
print(len(items))
json.dump(items,open('holes.json','w'))
