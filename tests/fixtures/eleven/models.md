# Models

Bản cắt ngắn cho bài thử: chỉ có các bảng và câu mà Synchro đọc.

## Flagship models

#### [Eleven v4](/docs/overview/models#eleven-v4)

## Models overview

| Model ID                     | Description                                   | Languages                                                          |
| ---------------------------- | --------------------------------------------- | ------------------------------------------------------------------ |
| `eleven_v4`                  | Expressive speech                             | [90+ languages](/docs/overview/models#supported-languages)         |
| `eleven_v4_turbo`            | Expressive speech, real time                  | [90+ languages](/docs/overview/models#supported-languages)         |
| `eleven_v3`                  | Expressive speech, previous generation        | [70+ languages](/docs/overview/models#supported-languages)         |
| `eleven_ttv_v4`              | Voice design (Text to Voice)                  | [90+ languages](/docs/overview/models#supported-languages)         |
| `eleven_ttv_v3`              | Voice design (Text to Voice)                  | [70+ languages](/docs/overview/models#supported-languages)         |
| `eleven_multilingual_v2`     | Long reading                                  | `en`, `ja`, `zh`, `de`, `fr`, `ko`, `es`, `id`                     |
| `eleven_flash_v2_5`          | Fast speech                                   | All `eleven_multilingual_v2` languages plus: `hu`, `no`, `vi`      |
| `eleven_voice_changer_v2`    | Speech to Speech                              | Any language                                                       |
| `scribe_v2_realtime`         | Live transcription                            | [90+ languages](/docs/overview/capabilities/speech-to-text)        |
| `scribe_v2`                  | Transcription, succeeded by `scribe_v3`       | [90+ languages](/docs/overview/capabilities/speech-to-text)        |
| `scribe_v2_medical`          | Transcription for medical audio               | [90+ languages](/docs/overview/capabilities/speech-to-text)        |
| `eleven_text_to_sound_v3`    | Sound effects                                 | N/A                                                                |
| `eleven_realtime_v1_max`     | Voice agent                                   | [90+ languages](/docs/overview/models#supported-languages)         |
| `music_v2_5`                 | Music                                         | `en`, `es`, `de`, `ja`, and more                                   |
| `eleven_lipsync_v1`          | Lip movements of a video                      | N/A                                                                |

### Deprecated models

> **Error**
>
> The `music_v1` model is deprecated and will be removed on **January 31, 2027**. The
> `eleven_text_to_sound_v2` model is deprecated and will be removed on **March 1, 2027**. Please
> use the replacement models below.

| Model ID                     | Description                | Languages                                  | Replacement model suggestion |
| ---------------------------- | -------------------------- | ------------------------------------------ | ---------------------------- |
| `eleven_turbo_v2_5`          | First low-latency model    | `en`, `ja`, `vi`                           | `eleven_flash_v2_5`          |
| `eleven_turbo_v2`            | First low-latency model    | `en`                                       | `eleven_flash_v2`            |
| `eleven_multilingual_sts_v2` | Voice Changer v1           | `en`, `ja`, `zh`                           | `eleven_voice_changer_v2`    |
| `eleven_english_sts_v2`      | Voice Changer v1 English   | `en`                                       | `eleven_voice_changer_v2`    |
| `scribe_v1`                  | First transcription        | [90+ languages](/docs/speech-to-text)      | `scribe_v2`                  |
| `music_v1`                   | First music model          | `en`, `es`, `de`, `ja`, and more           | `music_v2_5`                 |
| `eleven_text_to_sound_v2`    | First sound effects        | N/A                                        | `eleven_text_to_sound_v3`    |

## Character limits

| Model ID                 | Character limit | Approximate audio duration |
| ------------------------ | --------------- | -------------------------- |
| `eleven_v4`              | 100,000         | \~100 minutes              |
| `eleven_flash_v2_5`      | 40,000          | \~40 minutes               |
| `eleven_multilingual_v2` | 10,000          | \~10 minutes               |

## Scribe v3

Transcription of recorded audio. Pass `scribe_v3` as `model_id`.

## Scribe v3 Live

Live transcription. Pass `scribe_v3_live` as the `model_id` query parameter.

## Scribe v3 Live Medical

> **Info**
>
> Scribe v3 Live Medical is available in ElevenAgents only.
