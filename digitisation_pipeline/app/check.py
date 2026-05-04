# import chromadb
# client = chromadb.PersistentClient(path="./gbif_vector_db")

# collections = client.list_collections()
# print("Collections:", collections)

# for col in collections:
#     c = client.get_collection(col.name)
#     print(col.name, "count:", c.count())

import torch
print(torch.cuda.is_available())