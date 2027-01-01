ARG BASE=ghcr.io/lee101/h3-cog:cu130-20261031-flex-r4
FROM ${BASE}

ARG PACKED_QKV=0
COPY patch_packed.py /tmp/patch_packed.py
RUN if [ "$PACKED_QKV" = 1 ]; then python /tmp/patch_packed.py /opt/ComfyUI/comfy/ldm/minimax/model.py; fi
COPY hopper_attention.py /opt/ComfyUI/custom_nodes/h3_hopper_attention.py
