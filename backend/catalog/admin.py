from io import BytesIO

from django import forms
from django.contrib import admin
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image, ImageOps, UnidentifiedImageError

from .models import Part

MAX_BYTES = 5 * 1024 * 1024
MAX_PIXELS = 12_000_000


class PartForm(forms.ModelForm):
    # Validate dimensions/format before Pillow decodes the raster.
    photo = forms.FileField(label='上传图片', required=False, widget=forms.ClearableFileInput,
                            help_text='JPEG、PNG、WebP，最多 5 MiB / 1200 万像素；统一转为 JPEG。')

    class Meta:
        model = Part
        fields = ('kind', 'series', 'name', 'details', 'photo')

    def clean_kind(self):
        value = self.cleaned_data['kind']
        if not self.instance._state.adding and value != self.instance.kind:
            raise forms.ValidationError('已有部件不能变更分类。')
        return value

    def clean_photo(self):
        upload = self.cleaned_data['photo']
        if self.add_prefix('photo') not in self.files:
            return upload
        if upload.size > MAX_BYTES:
            raise forms.ValidationError('图片不得超过 5 MiB。')
        try:
            with Image.open(upload, formats=('JPEG', 'PNG', 'WEBP')) as original:
                if original.width * original.height > MAX_PIXELS or getattr(original, 'is_animated', False):
                    raise forms.ValidationError('仅接受 1200 万像素以内的静态图片。')
                original.load()
                image = ImageOps.exif_transpose(original)
                image.thumbnail((2048, 2048))
                # Flatten transparency; write a new image without user metadata.
                rgba = image.convert('RGBA')
                rgb = Image.new('RGB', image.size, 'white')
                rgb.paste(rgba, mask=rgba.getchannel('A'))
                output = BytesIO()
                rgb.save(output, format='JPEG', quality=88)
        except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError, SyntaxError) as exc:
            raise forms.ValidationError('无法读取图片；仅接受有效的 JPEG、PNG 或 WebP。') from exc
        return SimpleUploadedFile('converted.jpg', output.getvalue(), content_type='image/jpeg')


@admin.register(Part)
class PartAdmin(admin.ModelAdmin):
    form = PartForm
    list_display = ('name', 'series', 'kind', 'id')
    list_filter = ('kind',)
    search_fields = ('name', 'series', 'id', 'legacy_mappings__key')
    readonly_fields = ('id', 'asset', 'legacy_keys')
    list_per_page = 50

    @admin.display(description='旧站映射')
    def legacy_keys(self, part):
        return '、'.join(part.legacy_mappings.values_list('key', flat=True)) if part and not part._state.adding else '—'
