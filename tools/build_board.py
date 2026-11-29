import numpy as np, cv2, json
lab=np.load('lab.npy'); cls=json.load(open('classified.json'))
MAIN=[74,71,63,50,44,39,41,42,45,46,47,49,43,36,34,29,27,25,28,30,32,24,16,12,11,10,8,7,6,9,18,23,33,38,48,52,65,72,75,76,77,78,73]
PIT=[61,55,56,59,58,57,60]
cells={}
for c in cls:
    if c['cell'] is None: continue
    d=cells.setdefault(c['cell'],{'cost':None,'sym':[]})
    if c['kind']=='cost': d['cost']=int(c['txt'])
    elif c['kind']=='Pc': d['sym'].append({'t':'course'})
    elif c['kind']=='Pe': d['sym'].append({'t':'event'})
    elif c['kind']=='S': d['sym'].append({'t':'sponsor'})
    elif c['kind']=='bonus': d['sym'].append({'t':'bonus','n':int(c['txt'])})
    elif c['kind']=='malus': d['sym'].append({'t':'malus','n':9})
cells[6]['sym'].append({'t':'course'})   # missed by detector, verified visually
# fix bonus values by visual reading: 9 at cell 9, 8 elsewhere
for k,v in cells.items():
    for s in v['sym']:
        if s['t']=='bonus': s['n']=9 if k==9 else 8
# anchors: max of distance transform
out={}
for cid in MAIN+PIT:
    m=(lab==cid).astype(np.uint8)
    dt=cv2.distanceTransform(m,cv2.DIST_L2,5)
    y,x=np.unravel_index(dt.argmax(),dt.shape)
    ys,xs=np.nonzero(m)
    out[cid]={'id':cid,'cost':cells[cid]['cost'],'sym':cells[cid]['sym'],'ax':int(x),'ay':int(y),'cx':int(xs.mean()),'cy':int(ys.mean()),'bb':[int(xs.min()),int(ys.min()),int(xs.max()),int(ys.max())]}
json.dump({'main':MAIN,'pit':PIT,'cells':out},open('board_raw.json','w'))
print(len(MAIN),len(PIT))
for cid in MAIN+PIT: print(cid,out[cid]['cost'],[ (s['t'],s.get('n')) for s in out[cid]['sym']])
# overlay check
im=cv2.imread('/mnt/user-data/uploads/41137024-image.jpg')
for i,cid in enumerate(MAIN):
    o=out[cid]; cv2.circle(im,(o['cx'],o['cy']),22,(0,0,0),-1); cv2.putText(im,str(i),(o['cx']-18,o['cy']+9),cv2.FONT_HERSHEY_SIMPLEX,0.9,(255,255,255),2)
for i,cid in enumerate(PIT):
    o=out[cid]; cv2.circle(im,(o['cx'],o['cy']),22,(200,0,200),-1); cv2.putText(im,'p%d'%i,(o['cx']-20,o['cy']+9),cv2.FONT_HERSHEY_SIMPLEX,0.8,(255,255,255),2)
cv2.imwrite('order.jpg',cv2.resize(im,None,fx=0.5,fy=0.5))
