"use client";

import {
  useParams,
  useRouter,
  useSearchParams,
} from "next/navigation";
import {
  memo,
  useEffect,
  useState,
} from "react";

import ProductInnerHero from "@/components/sections/innerproduct/InnerProductHero";
import ProductInfoSection from "@/components/sections/innerproduct/ProductInfo";
import ProductShowcaseGallery from "@/components/sections/innerproduct/ProductShowcaseGallery";
import InnerProductSkeleton from "@/components/sections/innerproduct/InnerProductSkeleton";

import {
  getProduct,
  getFamilyProducts,
  getCategoryProducts,
  getGroupProducts,
} from "@/lib/products";

import { mapProduct } from "@/lib/mapProduct";

const InnerProductPage = memo(function InnerProductPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();

  const collection = params.collection as string;
  const familyId = params.id as string;

  const [product, setProduct] = useState<any>(null);
  const [relatedModelIds, setRelatedModelIds] = useState<string[]>([]);
  const [modelFamilies, setModelFamilies] = useState<any[]>([]);
  const [modelImages, setModelImages] = useState<Record<string, string>>({});

  const [activeModel, setActiveModel] =
    useState(
      (searchParams.get("model") || familyId).replace(/\s+/g, "+").toUpperCase()
    );

  useEffect(() => {
    const modelFromUrl = searchParams.get("model");
    if (modelFromUrl) {
      setActiveModel(modelFromUrl.replace(/\s+/g, "+").toUpperCase());
    }
  }, [searchParams]);

  useEffect(() => {
    let cancelled = false;

    async function loadProduct() {
      if (!activeModel) return;

      const rawProduct = await getProduct(activeModel);
      if (!rawProduct || cancelled) return;

      const [familyProducts, categoryProducts] = await Promise.all([
        rawProduct.family ? getFamilyProducts(rawProduct.family) : Promise.resolve([]),
        rawProduct.category
          ? getCategoryProducts(rawProduct.category)
          : getGroupProducts(rawProduct.group_name),
      ]);

      if (cancelled) return;

      const relatedModels = familyProducts.length > 0 ? familyProducts : categoryProducts;
      setRelatedModelIds(relatedModels.map((p: any) => p.model));
      setModelImages(
        Object.fromEntries(
          relatedModels
            .filter((p: any) => p.hero_image)
            .map((p: any) => [String(p.model).toUpperCase(), p.hero_image])
        )
      );

      const familyMap: any = {};
      if (familyProducts.length > 0) {
        categoryProducts.forEach((item: any) => {
          if (!familyMap[item.family]) {
            familyMap[item.family] = { familyName: item.family, models: [] };
          }
          familyMap[item.family].models.push(item.model);
        });
      } else {
        categoryProducts.forEach((item: any) => {
          const key = item.group_name || "General";
          if (!familyMap[key]) {
            familyMap[key] = { familyName: key, models: [] };
          }
          familyMap[key].models.push(item.model);
        });
      }

      setModelFamilies(Object.values(familyMap));
      const mapped = await mapProduct(rawProduct, familyProducts.length > 0 ? familyProducts : categoryProducts);
      if (!cancelled) setProduct(mapped);
    }

    loadProduct();

    return () => { cancelled = true; };
  }, [activeModel]);

  if (!product) {
    return <InnerProductSkeleton />;
  }

  const handleModelChange = (newId: string) => {
    setActiveModel(newId.toUpperCase());
    router.replace(
      `/product/${collection}/${familyId}?model=${newId.toLowerCase()}`,
      { scroll: false }
    );
  };

  return (
    <main className="bg-black min-h-screen">
      <ProductInnerHero data={product.hero} />
      <ProductInfoSection
        config={product.config}
        activeId={activeModel}
        onModelChange={handleModelChange}
        permutations={product.permutations}
        allModelIds={relatedModelIds}
        modelFamilies={modelFamilies}
        modelImages={modelImages}
        description={product.hero.description}
        heroImage={product.hero.images?.[0]}
        applicationImage={product.gallery.find((image: string) => image !== product.hero.images?.[0])}
      />
      <ProductShowcaseGallery images={product.gallery} />
    </main>
  );
});

export default InnerProductPage;
