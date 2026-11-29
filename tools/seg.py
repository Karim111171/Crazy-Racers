import numpy as np, cv2
im=cv2.imread('/mnt/user-data/uploads/41137024-image.jpg')
rgb=im[:,:,::-1].astype(int)
r,g,b=rgb[...,0],rgb[...,1],rgb[...,2]
mx=rgb.max(2); mn=rgb.min(2)
road=((mx-mn)<=14)&(mx>=55)&(mx<=125)
road=road.astype(np.uint8)
# remove small noise (digits, circles are separate colors; open to detach)
road=cv2.morphologyEx(road,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
n,lab,stats,cent=cv2.connectedComponentsWithStats(road,connectivity=4)
print(n)
big=[(i,stats[i,4]) for i in range(1,n) if stats[i,4]>3000]
print(len(big)); 
big.sort(key=lambda t:-t[1]); print(big[:15]); print(big[-15:])
np.save('lab.npy',lab)
