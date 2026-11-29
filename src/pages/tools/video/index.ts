import { tool as videoAddAudio } from './add-audio/meta';
import { tool as videoChangeSpeed } from './change-speed/meta';
import { tool as videoCompress } from './compress/meta';
import { tool as videoCropVideo } from './crop-video/meta';
import { tool as videoFlip } from './flip/meta';
import { tool as videoLoop } from './loop/meta';
import { tool as videoMergeVideo } from './merge-video/meta';
import { tool as videoResize } from './resize/meta';
import { tool as videoRotate } from './rotate/meta';
import { tool as videoTrim } from './trim/meta';

export const videoTools = [
  videoTrim,
  videoCompress,
  videoMergeVideo,
  videoCropVideo,
  videoResize,
  videoRotate,
  videoFlip,
  videoLoop,
  videoChangeSpeed,
  videoAddAudio
];
