# The sample editor's machine-learned separation (site/js/tia-separate-ml.js, plan section 13): onnxruntime-web's
# WebAssembly build (MIT, Microsoft) and SCNet small, int8 (scnet.int8.onnx: SCNet by its authors, starrytong/SCNet,
# MIT, weights MIT by their author in starrytong/SCNet#35; the checkpoint as Music-Source-Separation-Training
# distributes it; ONNX export and compaction by audiojs). `make site` downloads each file once into
# build/downloads/onnx, checks its SHA-256, and copies the runtime into build/site/js/onnx/ and the model into
# build/site/models/. The page loads them only when the model is first used.
#
# To update the runtime: set ORT_VERSION and the three hashes from jsDelivr's file list
# (https://data.jsdelivr.com/v1/packages/npm/onnxruntime-web@<version>?structure=flat, base64 to hex). The model is
# pinned to a revision of https://huggingface.co/audiojs/scnet, its hash as the model card and the LFS pointer give it.
ORT_VERSION := 1.31.1
ORT_URL := https://cdn.jsdelivr.net/npm/onnxruntime-web@$(ORT_VERSION)/dist
ORT_FILES := ort.wasm.min.js ort-wasm-simd-threaded.mjs ort-wasm-simd-threaded.wasm
SHA256_ort.wasm.min.js := b8a78c408c40da65fdc8ba0846f7b2948e92a4c6d6b23cc8e4165e428ad95443
SHA256_ort-wasm-simd-threaded.mjs := 30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3
SHA256_ort-wasm-simd-threaded.wasm := 4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d

SCNET_FILE := scnet.int8.onnx
SCNET_URL := https://huggingface.co/audiojs/scnet/resolve/e71bcdb42bce1d62b7fae25ba90fcbcf90f73f46/$(SCNET_FILE)
SHA256_scnet.int8.onnx := 98228931494151762a1c4ab1ec7899a894b1f81fd4a509921a9d2f9bacc50845
