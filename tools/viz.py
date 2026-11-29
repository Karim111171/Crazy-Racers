import numpy as np, cv2
lab=np.load('lab.npy'); im=cv2.imread('/mnt/user-data/uploads/41137024-image.jpg')
n=lab.max()+1
rng=np.random.RandomState(3)
cols=rng.randint(40,255,(n,3))
out=im.copy()
for i in range(1,n):
    m=lab==i
    if m.sum()>3000:
        out[m]=(0.35*out[m]+0.65*cols[i]).astype(np.uint8)
        ys,xs=np.nonzero(m); cv2.putText(out,str(i),(int(xs.mean())-20,int(ys.mean())),cv2.FONT_HERSHEY_SIMPLEX,1.4,(0,0,0),4)
cv2.imwrite('seg.jpg',cv2.resize(out,None,fx=0.5,fy=0.5))
