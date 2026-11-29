import numpy as np, cv2
lab=np.load('lab.npy')
ids=[i for i in range(1,lab.max()+1) if (lab==i).sum()>3000 and i not in (20,67)]
adj={}
for i in ids:
    m=(lab==i).astype(np.uint8)
    d=cv2.dilate(m,np.ones((15,15),np.uint8))>0
    nb=set(np.unique(lab[d]))-{0,i}
    adj[i]=sorted(n for n in nb if n in ids)
for i in (61,60,55,57,65,72,71,74,63,73,75):
    print(i,adj[i])
import json; json.dump(adj,open('adj.json','w'))
