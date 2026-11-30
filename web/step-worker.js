/* OpenCascade tessellation off the UI thread. Transfer typed buffers without cloning. */
importScripts("/vendor/occt/occt-import-js.js");
let runtime;
self.onmessage=async ({data})=>{
 try{
  runtime=runtime||occtimportjs({locateFile:path=>new URL("/vendor/occt/"+path,self.location.origin).href});
  const occt=await runtime;
  const cad=occt.ReadStepFile(new Uint8Array(data.buffer),{
   linearUnit:"millimeter",linearDeflectionType:"bounding_box_ratio",
   linearDeflection:data.quality==="fine"?.001:.003,angularDeflection:data.quality==="fine"?.5:.6
  });
  if(!cad?.success||!Array.isArray(cad.meshes)||!cad.meshes.length)throw Error("OpenCascade не смог построить геометрию из STEP-файла.");
  const meshes=[],transfer=[];let bytes=0;
  for(const part of cad.meshes){
   const raw=part.attributes?.position?.array;if(!raw||raw.length<9)continue;
   const positions=new Float32Array(raw);
   const sourceNormals=part.attributes?.normal?.array;
   const normals=sourceNormals?.length===positions.length?new Float32Array(sourceNormals):null;
   const rawIndices=part.index?.array;
   const indices=rawIndices?.length?new Uint32Array(Array.isArray(rawIndices[0])?rawIndices.flat():rawIndices):null;
   for(const array of [positions,normals,indices])if(array){transfer.push(array.buffer);bytes+=array.byteLength}
   meshes.push({positions,normals,indices,color:part.color,brep_faces:part.brep_faces,name:part.name});
  }
  if(!meshes.length)throw Error("STEP-файл не содержит отображаемых тел.");
  self.postMessage({meshes,bytes},transfer);
 }catch(error){self.postMessage({error:error?.message||String(error)});}
};
