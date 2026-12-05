from django.core import signing
from rest_framework.exceptions import ValidationError

from apps.courses.serializers import PageQuery


def paginate(items, params, *, scope, key):
    query = PageQuery(data=params)
    query.is_valid(raise_exception=True)
    data = query.validated_data
    start = 0
    salt = "staff.page:" + scope
    if "cursor" in data:
        try:
            after = signing.loads(data["cursor"], salt=salt)
            start = next(i + 1 for i, item in enumerate(items) if key(item) == after)
        except signing.BadSignature, StopIteration, ValueError, TypeError:
            raise ValidationError({"cursor": ["Invalid pagination cursor."]}) from None
    page = items[start : start + data["limit"]]
    cursor = (
        signing.dumps(key(page[-1]), salt=salt)
        if page and start + len(page) < len(items)
        else None
    )
    return page, cursor
