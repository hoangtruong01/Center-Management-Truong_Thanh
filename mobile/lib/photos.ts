import * as ImagePicker from "expo-image-picker";

const asFile = (a: ImagePicker.ImagePickerAsset) => ({
  uri: a.uri,
  name: a.fileName,
  mimeType: a.mimeType,
  size: a.fileSize,
});

/**
 * Photos chosen from the library, null when cancelled. "Compatible" asks iOS for a JPG
 * instead of HEIC, which browsers cannot show; a lower quality alone keeps the HEIC file.
 */
export async function pickLibraryPhotos(limit: number) {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: true,
    selectionLimit: limit,
    quality: 0.7,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  return result.canceled ? null : result.assets.map(asFile);
}

/** The photo just taken, null when cancelled. Ask for the camera permission first. */
export async function takeCameraPhoto() {
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.7 });
  return result.canceled ? null : result.assets.map(asFile);
}
