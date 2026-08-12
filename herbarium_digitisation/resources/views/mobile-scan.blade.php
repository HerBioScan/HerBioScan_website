<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>HerbaScan — Phone Upload</title>
    <style>
        :root { color-scheme: light dark; }
        * { box-sizing: border-box; }
        body {
            margin: 0;
            padding: 1.5rem 1rem 3rem;
            font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
            background: #f4f5f2;
            color: #1b1b18;
        }
        .card {
            max-width: 480px;
            margin: 0 auto;
            background: #fff;
            border-radius: 12px;
            padding: 1.5rem;
            box-shadow: 0 1px 3px rgba(0,0,0,0.08);
        }
        h1 { font-size: 1.25rem; margin: 0 0 0.25rem; }
        p.sub { margin: 0 0 1.25rem; color: #6b6b64; font-size: 0.9rem; }
        label { display: block; font-size: 0.85rem; font-weight: 600; margin-bottom: 0.35rem; }
        input[type="text"] {
            width: 100%; padding: 0.6rem; border: 1px solid #d8d8d2; border-radius: 8px;
            font-size: 1rem; margin-bottom: 1rem;
        }
        .capture-row { display: flex; gap: 0.5rem; margin-bottom: 0.75rem; }
        .capture-row button { flex: 1; }
        .count-label { font-size: 0.8rem; color: #6b6b64; margin-bottom: 0.5rem; }
        .previews { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1rem; }
        .previews .thumb { position: relative; }
        .previews img {
            width: 72px; height: 72px; object-fit: cover; border-radius: 8px; border: 1px solid #e2e2dc; display: block;
        }
        .previews .remove {
            position: absolute; top: -6px; right: -6px; width: 20px; height: 20px; border-radius: 50%;
            background: #9b2020; color: #fff; border: none; font-size: 0.7rem; line-height: 1; cursor: pointer;
            padding: 0;
        }
        button {
            width: 100%; padding: 0.75rem; border: none; border-radius: 8px;
            background: #1b1b18; color: #fff; font-size: 1rem; font-weight: 600; cursor: pointer;
        }
        .capture-row button {
            background: transparent; color: #1b1b18; border: 1px solid #1b1b18; font-size: 0.85rem;
        }
        button:disabled { opacity: 0.5; cursor: not-allowed; }
        .progress-wrap {
            display: none; height: 8px; border-radius: 4px; background: #eceae5; margin-top: 1rem; overflow: hidden;
        }
        .progress-bar { height: 100%; width: 0%; background: #1b1b18; transition: width 0.15s linear; }
        .progress-label { font-size: 0.8rem; color: #6b6b64; margin-top: 0.35rem; text-align: center; }
        .camera-view { margin-bottom: 1rem; }
        .camera-view video { width: 100%; border-radius: 8px; background: #000; margin-bottom: 0.5rem; }
        .banner {
            padding: 0.75rem 1rem; border-radius: 8px; margin-bottom: 1rem; font-size: 0.9rem;
        }
        .banner.success { background: #e6f4ea; color: #1e6b34; }
        .banner.error { background: #fbe7e7; color: #9b2020; }
        @media (prefers-color-scheme: dark) {
            body { background: #17171a; color: #e9e9e4; }
            .card { background: #232326; box-shadow: none; }
            p.sub { color: #9a9a94; }
            input[type="text"] { background: #17171a; border-color: #3a3a3e; color: #e9e9e4; }
            .previews img { border-color: #3a3a3e; }
            .count-label { color: #9a9a94; }
            button { background: #e9e9e4; color: #17171a; }
            .capture-row button { background: transparent; color: #e9e9e4; border-color: #e9e9e4; }
            .progress-wrap { background: #3a3a3e; }
            .progress-bar { background: #e9e9e4; }
        }
    </style>
</head>
<body>
    <div class="card">
        <h1>Upload specimen photos</h1>
        <p class="sub">Take or choose photos below, then upload. Only the photos you submit here are sent — nothing else on your phone.</p>

        @if (!empty($success))
            <div class="banner success">Uploaded. Job <strong>{{ $jobId }}</strong> is now queued for quality check.</div>
        @endif
        @if (!empty($error))
            <div class="banner error">{{ $error }}</div>
        @endif
        @if ($errors->any())
            <div class="banner error">
                {{ $errors->first() }}
            </div>
        @endif

        <form id="scan-form" method="POST" action="{{ $actionUrl }}" enctype="multipart/form-data">
            @csrf
            <label for="run_name">Batch name (optional)</label>
            <input type="text" id="run_name" name="run_name" placeholder="e.g. Site A specimens">

            <label>Photos</label>
            <div class="capture-row">
                <button type="button" id="camera-btn">📷 Take Photo</button>
                <button type="button" id="gallery-btn">🖼️ Choose from Gallery</button>
            </div>
            <div class="camera-view" id="camera-view" style="display:none;">
                <video id="camera-video" autoplay playsinline muted></video>
                <div class="capture-row">
                    <button type="button" id="shutter-btn">⬤ Capture</button>
                    <button type="button" id="camera-close-btn">Close</button>
                </div>
            </div>
            <!-- Fallback only: used when getUserMedia is unsupported or permission is denied. -->
            <input type="file" id="camera-input" accept="image/*" capture="environment" hidden>
            <input type="file" id="gallery-input" accept="image/*" multiple hidden>

            <div class="count-label" id="count-label">No photos selected yet</div>
            <div class="previews" id="previews"></div>

            <button type="submit" id="submit-btn" disabled>Upload</button>

            <div class="progress-wrap" id="progress-wrap">
                <div class="progress-bar" id="progress-bar"></div>
            </div>
            <div class="progress-label" id="progress-label"></div>
        </form>
    </div>

    <script>
        (function () {
            var form = document.getElementById('scan-form');
            var cameraBtn = document.getElementById('camera-btn');
            var galleryBtn = document.getElementById('gallery-btn');
            var cameraInput = document.getElementById('camera-input');
            var galleryInput = document.getElementById('gallery-input');
            var cameraView = document.getElementById('camera-view');
            var cameraVideo = document.getElementById('camera-video');
            var shutterBtn = document.getElementById('shutter-btn');
            var cameraCloseBtn = document.getElementById('camera-close-btn');
            var cameraStream = null;
            var liveLoopTimer = null;
            var previews = document.getElementById('previews');
            var countLabel = document.getElementById('count-label');
            var submitBtn = document.getElementById('submit-btn');
            var progressWrap = document.getElementById('progress-wrap');
            var progressBar = document.getElementById('progress-bar');
            var progressLabel = document.getElementById('progress-label');
            var statusUrl = @json($statusUrl ?? null);

            var selectedFiles = [];

            function csrfToken() {
                return form.querySelector('input[name="_token"]').value;
            }

            // ponytail: fire-and-forget status pings, desktop view is a nice-to-have
            function postStatus(status, count, thumbnailBlob) {
                if (!statusUrl) return;
                var fd = new FormData();
                fd.append('_token', csrfToken());
                fd.append('status', status);
                fd.append('photo_count', count);
                if (thumbnailBlob) fd.append('thumbnail', thumbnailBlob, 'thumb.jpg');
                fetch(statusUrl, { method: 'POST', body: fd, headers: { Accept: 'application/json' } })
                    .then(function (res) {
                        if (!res.ok) res.text().then(function (t) { console.error('postStatus failed', res.status, t); });
                    })
                    .catch(function (err) { console.error('postStatus network error', err); });
            }

            // Downscales to a small square JPEG — doubles as both the post-shutter
            // confirmation thumbnail and (via frameTick below) the live-view image,
            // so it needs to be big enough to actually see the specimen by.
            function generateThumbnail(file, callback) {
                var img = new Image();
                var url = URL.createObjectURL(file);
                img.onload = function () {
                    var size = 240;
                    var canvas = document.createElement('canvas');
                    canvas.width = size;
                    canvas.height = size;
                    var ctx = canvas.getContext('2d');
                    var scale = Math.max(size / img.width, size / img.height);
                    var w = img.width * scale, h = img.height * scale;
                    ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
                    URL.revokeObjectURL(url);
                    canvas.toBlob(function (blob) { callback(blob); }, 'image/jpeg', 0.6);
                };
                img.src = url;
            }

            function showSaveStep(jobId) {
                form.style.display = 'none';
                var box = document.createElement('div');
                box.innerHTML =
                    '<div class="banner success">Uploaded. Job <strong>' + jobId + '</strong> is now queued for quality check.</div>' +
                    '<p class="sub">Save copies of these photos to this phone before you go?</p>' +
                    '<div class="capture-row"><button type="button" id="save-btn">Save to phone</button><button type="button" id="skip-btn">Skip</button></div>';
                document.querySelector('.card').appendChild(box);

                box.querySelector('#save-btn').addEventListener('click', function () {
                    selectedFiles.forEach(function (file, index) {
                        var a = document.createElement('a');
                        a.href = URL.createObjectURL(file);
                        a.download = file.name || ('specimen-' + (index + 1) + '.jpg');
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        URL.revokeObjectURL(a.href);
                    });
                    box.querySelector('.capture-row').outerHTML =
                        '<div class="count-label">Saved ' + selectedFiles.length + ' photo(s) to your phone.</div>';
                });

                box.querySelector('#skip-btn').addEventListener('click', function () {
                    box.querySelector('.capture-row').remove();
                });
            }

            // In-page camera so the shutter goes straight to RAM — no OS
            // camera app confirm/retake screen in the way.
            function openLiveCamera() {
                if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                    cameraInput.click();
                    return;
                }
                navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
                    .then(function (stream) {
                        cameraStream = stream;
                        cameraVideo.srcObject = stream;
                        cameraView.style.display = 'block';
                        frameTick();
                    })
                    .catch(function (err) {
                        console.error('getUserMedia failed, falling back to OS camera', err);
                        cameraInput.click();
                    });
            }

            function closeLiveCamera() {
                if (cameraStream) {
                    cameraStream.getTracks().forEach(function (track) { track.stop(); });
                    cameraStream = null;
                }
                if (liveLoopTimer) {
                    clearTimeout(liveLoopTimer);
                    liveLoopTimer = null;
                }
                cameraView.style.display = 'none';
            }

            // Shared by the manual shutter button and a remote capture request
            // from the desktop, so both paths behave identically.
            function capturePhoto() {
                var canvas = document.createElement('canvas');
                canvas.width = cameraVideo.videoWidth;
                canvas.height = cameraVideo.videoHeight;
                canvas.getContext('2d').drawImage(cameraVideo, 0, 0);
                canvas.toBlob(function (blob) {
                    if (!blob) return;
                    var file = new File([blob], 'capture-' + Date.now() + '.jpg', { type: 'image/jpeg' });
                    selectedFiles.push(file);
                    render();
                    generateThumbnail(file, function (thumb) { postStatus('photo', selectedFiles.length, thumb); });
                }, 'image/jpeg', 0.9);
            }

            // Near-live view: pushes a downscaled frame to the desktop roughly
            // once a second while the camera is open, and piggybacks the
            // desktop's "capture now" command on that same response — no
            // separate channel needed. Stops itself once the camera closes.
            function frameTick() {
                if (!cameraStream) return;

                var canvas = document.createElement('canvas');
                var size = 240;
                var scale = Math.max(size / cameraVideo.videoWidth, size / cameraVideo.videoHeight);
                var w = cameraVideo.videoWidth * scale, h = cameraVideo.videoHeight * scale;
                canvas.width = size;
                canvas.height = size;
                canvas.getContext('2d').drawImage(cameraVideo, (size - w) / 2, (size - h) / 2, w, h);

                canvas.toBlob(function (blob) {
                    if (!statusUrl || !blob) {
                        liveLoopTimer = setTimeout(frameTick, 800);
                        return;
                    }
                    var fd = new FormData();
                    fd.append('_token', csrfToken());
                    fd.append('status', 'frame');
                    fd.append('photo_count', selectedFiles.length);
                    fd.append('thumbnail', blob, 'frame.jpg');
                    fetch(statusUrl, { method: 'POST', body: fd, headers: { Accept: 'application/json' } })
                        .then(function (res) {
                            if (!res.ok) {
                                return res.text().then(function (t) {
                                    console.error('frameTick failed', res.status, t);
                                    return null;
                                });
                            }
                            return res.json();
                        })
                        .then(function (data) {
                            if (data && data.capture_requested) capturePhoto();
                        })
                        .catch(function (err) { console.error('frameTick network error', err); })
                        .then(function () {
                            liveLoopTimer = setTimeout(frameTick, 800);
                        });
                }, 'image/jpeg', 0.5);
            }

            shutterBtn.addEventListener('click', capturePhoto);
            cameraCloseBtn.addEventListener('click', closeLiveCamera);

            postStatus('connected', 0, null);

            function render() {
                previews.innerHTML = '';
                selectedFiles.forEach(function (file, index) {
                    var thumb = document.createElement('div');
                    thumb.className = 'thumb';

                    var img = document.createElement('img');
                    img.src = URL.createObjectURL(file);
                    thumb.appendChild(img);

                    var remove = document.createElement('button');
                    remove.type = 'button';
                    remove.className = 'remove';
                    remove.textContent = '×';
                    remove.addEventListener('click', function () {
                        selectedFiles.splice(index, 1);
                        render();
                    });
                    thumb.appendChild(remove);

                    previews.appendChild(thumb);
                });

                countLabel.textContent = selectedFiles.length === 0
                    ? 'No photos selected yet'
                    : selectedFiles.length + ' photo' + (selectedFiles.length === 1 ? '' : 's') + ' selected';
                submitBtn.disabled = selectedFiles.length === 0;
            }

            cameraBtn.addEventListener('click', openLiveCamera);
            galleryBtn.addEventListener('click', function () { galleryInput.click(); });

            cameraInput.addEventListener('change', function () {
                if (cameraInput.files.length) {
                    var file = cameraInput.files[0];
                    selectedFiles.push(file);
                    render();
                    generateThumbnail(file, function (blob) { postStatus('photo', selectedFiles.length, blob); });
                }
                cameraInput.value = '';
            });

            galleryInput.addEventListener('change', function () {
                Array.prototype.forEach.call(galleryInput.files, function (file) {
                    selectedFiles.push(file);
                });
                galleryInput.value = '';
                render();
                var lastFile = selectedFiles[selectedFiles.length - 1];
                if (lastFile) {
                    generateThumbnail(lastFile, function (blob) { postStatus('photo', selectedFiles.length, blob); });
                }
            });

            form.addEventListener('submit', function (event) {
                event.preventDefault();
                if (!selectedFiles.length) return;

                closeLiveCamera();
                submitBtn.disabled = true;
                submitBtn.textContent = 'Uploading…';
                progressWrap.style.display = 'block';

                var formData = new FormData();
                formData.append('_token', form.querySelector('input[name="_token"]').value);
                formData.append('run_name', form.querySelector('#run_name').value);
                selectedFiles.forEach(function (file) {
                    formData.append('files[]', file);
                });

                var xhr = new XMLHttpRequest();
                xhr.open('POST', form.action);
                xhr.setRequestHeader('Accept', 'application/json');

                xhr.upload.onprogress = function (e) {
                    if (!e.lengthComputable) return;
                    var pct = Math.round((e.loaded / e.total) * 100);
                    progressBar.style.width = pct + '%';
                    progressLabel.textContent = pct + '%';
                };

                xhr.onload = function () {
                    var response = null;
                    try { response = JSON.parse(xhr.responseText); } catch (e) {}

                    if (xhr.status >= 200 && xhr.status < 300 && response && response.success) {
                        // Keep the page (and selectedFiles) alive instead of replacing the
                        // document, so the save-to-phone step below can still reach the files.
                        showSaveStep(response.jobId);
                        return;
                    }

                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Upload';
                    progressLabel.textContent = (response && response.message) || 'Upload failed — check your connection and try again.';
                };

                xhr.onerror = function () {
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Upload';
                    progressLabel.textContent = 'Upload failed — check your connection and try again.';
                };

                xhr.send(formData);
            });
        })();
    </script>
</body>
</html>
