  function validInternalPicture(picture) {
    if (!picture || typeof picture.id!=="string" || !sha256.test(picture.id)) return false;
    if (exactInternalFields(picture,"cell,id"))
      return typeof picture.cell==="string" && /^[A-M][1-9]\d{0,6}$/.test(picture.cell);
    return exactInternalFields(picture,"id,paragraph") && Number.isInteger(picture.paragraph) &&
      picture.paragraph>=1 && picture.paragraph<=6000;
  }

  function validInternalPictureAsset(item) {
    return exactInternalFields(item,"byteLength,content,height,id,mime,width") && typeof item.id==="string" && sha256.test(item.id) &&
      item.mime==="image/png" && Number.isInteger(item.byteLength) && item.byteLength>0 && item.byteLength<=maxInternalImageBytes &&
      [item.width,item.height].every(value=>Number.isInteger(value) && value>0 && value<=2048) &&
      item.width*item.height<=maxInternalImagePixels && typeof item.content==="string" &&
      item.content.length===4*Math.ceil(item.byteLength/3) && /^[A-Za-z0-9+/]+={0,2}$/.test(item.content) &&
      item.content.replace(/=+$/,"").length===Math.ceil(item.byteLength*4/3);
  }

  function internalPicturesMatch(catalog, media) {
    if (!Array.isArray(media) || media.length>200 || !media.every(validInternalPictureAsset)) return false;
    const refs = new Set(internalAllQuestions(catalog).flatMap(q=>q.picture ? [q.picture.id] : []));
    return refs.size===media.length && media.every(asset=>refs.delete(asset.id));
  }

  function readInternalMedia(snapshot) {
    return snapshot.data.objects.filter(row=>row.kind==="media").map(row=>{
      const asset=JSON.parse(row.text);
      if (asset?.id!==row.id) storageError("MEDIA_INTEGRITY");
      return asset;
    });
  }

  function paintInternalPicture(image, asset, text) {
    image.hidden=!asset;
    if (!asset) {image.removeAttribute("src");return;}
    const url="data:image/png;base64,"+asset.content;
    if (image.getAttribute("src")!==url) image.src=url;
    image.alt=text;
  }
