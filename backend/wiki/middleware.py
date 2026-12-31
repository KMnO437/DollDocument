class PrivateApiCache:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        # Nginx sets the policy according to the final static file status.
        # Cache-Control would otherwise survive the internal redirect twice.
        if 'X-Accel-Redirect' in response:
            del response['Cache-Control']
        elif (request.path_info.startswith('/api/') or
              getattr(request.resolver_match, 'url_name', None) == 'wiki_image_preview'):
            if response.status_code == 200 and getattr(response, 'public_image', False):
                response['Cache-Control'] = 'public, max-age=604800, immutable'
            else:
                response['Cache-Control'] = 'private, no-store'
        return response
