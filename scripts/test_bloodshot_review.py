import io
import json
import os
import unittest
from unittest.mock import patch
import bloodshot_review as br


class Review(unittest.TestCase):
    def test_upload_requires_opt_in_and_key(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(br.urllib.request, 'build_opener') as opener:
            self.assertFalse(br.review({'model':'test'})['sent'])
            with self.assertRaises(SystemExit):
                br.review({}, True)
            opener.assert_not_called()

    def test_review_once(self):
        with patch.dict(os.environ, {'OPENPATHS_API_KEY':'example'}), patch.object(br.urllib.request,'build_opener') as opener:
            send = opener.return_value.open
            send.return_value = io.BytesIO(b'{"choices":[{"message":{"content":"ok"}}]}')
            self.assertEqual(br.review({'model':'test'}, True)['review'], 'ok')
            send.assert_called_once()
            request = send.call_args[0][0]
            self.assertEqual(request.full_url, 'https://openpaths.io/v1/chat/completions')
            self.assertNotIn('example', json.dumps(json.loads(request.data)))

    def test_bounded_media(self):
        with patch.object(br,'run',return_value=b'61'):
            with self.assertRaises(ValueError):
                br.build('fixture','')

if __name__ == '__main__':
    unittest.main()
