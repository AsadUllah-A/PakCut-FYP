# Caption Module — Implementation Plan

The Caption Module will be implemented first in PakCut as the initial development priority.

## Objective

The objective of this module is to generate editable captions from the uploaded video, with support for the project's required **Hinglish (Roman)** caption mode and word-level caption editing.

## Caption Generation Approaches

Two approaches will be evaluated for speech-to-text transcription:

### Approach 1 — Whisper

The first implementation will use the **Whisper speech recognition model**.

**Workflow:**

```text
Uploaded Video
      ↓
Audio Extraction
      ↓
Whisper
      ↓
Speech-to-Text
      ↓
Transcript + Timestamps
      ↓
Caption Processing
      ↓
Caption Editor
```

Whisper will be implemented and tested first to evaluate its transcription accuracy on the project's target speech, particularly Urdu-English mixed speech.

### Approach 2 — Deepgram

If the Whisper implementation does not provide satisfactory transcription accuracy for the project's requirements, **Deepgram Speech-to-Text API** will be evaluated as the second approach.

**Workflow:**

```text
Uploaded Video
      ↓
Audio Extraction
      ↓
Deepgram Speech-to-Text API
      ↓
Transcript + Word Timestamps
      ↓
Caption Processing
      ↓
Caption Editor
```

Deepgram will be used through its API, so its speech-recognition model will not need to be trained locally.

## Approach Selection

The approaches will be evaluated based primarily on the quality of the generated transcription for the project's target speech.

The implementation order is:

1. Implement Whisper-based transcription.
2. Test transcription accuracy using project-relevant videos.
3. Evaluate the generated captions.
4. If the accuracy is not satisfactory, implement and evaluate Deepgram.
5. Use the approach that meets the project's caption-generation requirements.

This approach allows the caption module to be developed first while keeping the speech-to-text component replaceable.

## Caption Editing

After transcription, the generated captions will be provided to the caption editor.

The caption editor will support:

* Editing generated caption text
* Editing individual words
* Correcting spelling
* Changing caption font
* Changing caption color
* Changing caption style
* Changing caption placement
* Adjusting caption timing
* Deleting a caption segment
* Splitting a caption segment
* Merging caption segments
* Moving captions directly on the video

After the user saves the captions, the captions will be locked. If the user does not use the AI editing tools, the project can proceed to export.

## Initial Development Priority

The development sequence for this part of PakCut is:

```text
Video Upload
      ↓
Audio Extraction
      ↓
Whisper Implementation
      ↓
Transcription Testing
      ↓
Accuracy Evaluation
      ↓
 ┌─────────────────────┐
 │ Satisfactory?       │
 └─────────┬───────────┘
           │
      ┌────┴────┐
     YES        NO
      │          │
      ↓          ↓
Continue     Deepgram
with         Integration
Whisper          │
      │           ↓
      │      Accuracy Testing
      │           │
      └─────┬─────┘
            ↓
      Caption Processing
            ↓
       Caption Editor
            ↓
       Save Captions
            ↓
          Export
```

## Implementation Note

Whisper and Deepgram are treated as **alternative transcription approaches** for the caption-generation component. The purpose of evaluating both approaches is to determine which provides suitable transcription quality for PakCut's required speech and caption workflow.

The selection will be based on implementation testing rather than assuming in advance that one approach will provide better results.
