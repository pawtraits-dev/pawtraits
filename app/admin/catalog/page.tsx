'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Search, Filter, Star, Eye, Download, Tag, Calendar, User, Trash2, X, EyeOff, Wand2, Copy, Wrench, Upload, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { SupabaseService } from '@/lib/supabase';
import { AdminSupabaseService } from '@/lib/admin-supabase';
import type { ImageCatalogWithDetails, Breed, Theme, Style, Format, AnimalType, BreedCoatDetail, Outfit } from '@/lib/types';
import { CatalogImage } from '@/components/CloudinaryImageDisplay';
import ImageQrPanel from '@/components/admin/ImageQrPanel';
import PictureWordsPanel from '@/components/admin/PictureWordsPanel';
import CaptionPanel from '@/components/admin/CaptionPanel';
import FramePanel from '@/components/admin/FramePanel';
import PrintCropPanel from '@/components/admin/PrintCropPanel';
import { extractDescriptionTitle } from '@/lib/utils';
import ImageVariantGenerationModal from '@/components/ImageVariantGenerationModal';

export default function AdminCatalogPage() {
  const [images, setImages] = useState<ImageCatalogWithDetails[]>([]);
  const [breeds, setBreeds] = useState<Breed[]>([]);
  const [themes, setThemes] = useState<Theme[]>([]);
  const [styles, setStyles] = useState<Style[]>([]);
  const [formats, setFormats] = useState<Format[]>([]);
  const [outfits, setOutfits] = useState<Outfit[]>([]);
  const [availableCoats, setAvailableCoats] = useState<BreedCoatDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [animalType, setAnimalType] = useState<AnimalType | ''>('');
  const [selectedBreed, setSelectedBreed] = useState('');
  const [selectedTheme, setSelectedTheme] = useState('');
  const [selectedCollection, setSelectedCollection] = useState(''); // collection id, or 'none'
  const [collections, setCollections] = useState<{ id: string; parent_id: string | null; path: string; name: string; depth: number; sort_order: number; designs: number }[]>([]);
  const [selectedStyle, setSelectedStyle] = useState('');
  const [selectedFormat, setSelectedFormat] = useState('');
  const [featuredOnly, setFeaturedOnly] = useState(false);
  const [visibleOnly, setVisibleOnly] = useState(false);
  const [visibilityFilter, setVisibilityFilter] = useState(''); // 'all', 'public', 'hidden'
  const [ratingFilter, setRatingFilter] = useState('');
  // Variations and team versions made from each design on the page
  const [variantCounts, setVariantCounts] = useState<Record<string, { variations: number; teams: number }>>({});
  // The versions of one design, opened from its variant count
  const [variantsOf, setVariantsOf] = useState<ImageCatalogWithDetails | null>(null);
  const [variants, setVariants] = useState<{ id: string; title: string; label: string; kind: 'variation' | 'team'; thumb: string | null; hidden: boolean }[] | null>(null);
  const [variantsError, setVariantsError] = useState<string | null>(null);
  const openVariants = async (image: ImageCatalogWithDetails) => {
    setVariantsOf(image); setVariants(null); setVariantsError(null);
    try {
      const r = await fetch(`/api/admin/stock/trade-orders/designs/${image.id}/versions`, { credentials: 'include' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not load the variants');
      setVariants(d.versions);
    } catch (e: any) { setVariantsError(e.message); }
  };
  const openVariant = async (id: string) => {
    const img = await supabaseService.getImage(id).catch(() => null);
    if (!img) { setVariantsError('Could not open that variant'); return; }
    setVariantsOf(null);
    handleCardClick(img);
  };
  // Uploads (original designs) and/or the variations generated from them; remembered in this browser
  const [origin, setOriginState] = useState<'all' | 'uploads' | 'versions'>('all');
  useEffect(() => {
    try { const v = localStorage.getItem('pt_admin_catalog_origin'); if (v === 'uploads' || v === 'versions') setOriginState(v); } catch { /* private mode */ }
  }, []);
  const setOrigin = (v: 'all' | 'uploads' | 'versions') => {
    setOriginState(v);
    try { localStorage.setItem('pt_admin_catalog_origin', v); } catch { /* private mode */ }
  };
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalImages, setTotalImages] = useState(0);
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const [selectedImageForDetail, setSelectedImageForDetail] = useState<ImageCatalogWithDetails | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [selectedImageForVariation, setSelectedImageForVariation] = useState<ImageCatalogWithDetails | null>(null);
  const [showVariationModal, setShowVariationModal] = useState(false);
  const [fixingGelatoUrls, setFixingGelatoUrls] = useState(false);
  const [fixResults, setFixResults] = useState<any>(null);

  const supabaseService = new SupabaseService();
  const adminSupabaseService = new AdminSupabaseService();

  useEffect(() => {
    loadData();
  }, []);

  // Debounce search term
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 300);

    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Reset page when filters change (but not when page size changes)
  useEffect(() => {
    setPage(1);
  }, [animalType, selectedBreed, selectedTheme, selectedStyle, selectedFormat, featuredOnly, visibleOnly, visibilityFilter, ratingFilter, debouncedSearchTerm, selectedCollection, origin]);

  useEffect(() => {
    loadImages();
  }, [page, pageSize, animalType, selectedBreed, selectedTheme, selectedCollection, selectedStyle, selectedFormat, featuredOnly, visibleOnly, visibilityFilter, ratingFilter, debouncedSearchTerm, origin]);

  const loadData = async () => {
    try {
      console.log('Loading filter data via API endpoints...');
      
      // Use API endpoints instead of direct Supabase calls for better error handling
      const [breedsRes, themesRes, stylesRes, formatsRes, outfitsRes] = await Promise.all([
        fetch('/api/breeds').catch(err => ({ ok: false, error: err })),
        fetch('/api/themes').catch(err => ({ ok: false, error: err })),
        fetch('/api/styles').catch(err => ({ ok: false, error: err })),
        fetch('/api/formats').catch(err => ({ ok: false, error: err })),
        fetch('/api/outfits').catch(err => ({ ok: false, error: err }))
      ]);

      const breedsData = breedsRes.ok ? await breedsRes.json().catch(() => []) : [];
      const themesData = themesRes.ok ? await themesRes.json().catch(() => []) : [];
      const stylesData = stylesRes.ok ? await stylesRes.json().catch(() => []) : [];
      const formatsData = formatsRes.ok ? await formatsRes.json().catch(() => []) : [];
      const outfitsData = outfitsRes.ok ? await outfitsRes.json().catch(() => []) : [];

      console.log('Loaded filter data via API:', { breedsData, themesData, stylesData, formatsData, outfitsData });

      setBreeds(breedsData?.filter((b: any) => b.is_active) || []);
      setThemes(themesData?.filter((t: any) => t.is_active) || []);
      setStyles(stylesData?.filter((s: any) => s.is_active) || []);
      setFormats(formatsData?.filter((f: any) => f.is_active) || []);
      setOutfits(outfitsData?.filter((o: any) => o.is_active) || []);
      const cols = await adminSupabaseService.getCollections();
      if (cols.ok) setCollections(cols.data.collections || []);
      
      console.log('Set filter state:', { 
        breeds: breedsData?.filter((b: any) => b.is_active)?.length || 0,
        themes: themesData?.filter((t: any) => t.is_active)?.length || 0,
        styles: stylesData?.filter((s: any) => s.is_active)?.length || 0,
        formats: formatsData?.filter((f: any) => f.is_active)?.length || 0,
        outfits: outfitsData?.filter((o: any) => o.is_active)?.length || 0
      });
    } catch (error) {
      console.error('Error loading filter data:', error);
    }
  };

  const loadImages = async () => {
    try {
      setLoading(true);
      const imageData = await supabaseService.getImages({
        page,
        limit: pageSize,
        breedId: selectedBreed || null,
        themeId: selectedTheme || null,
        // A collection includes the collections inside it (NFL → every NFL team)
        collectionIds: selectedCollection === 'none' ? 'none' : selectedCollection
          ? (() => { const sel = collections.find(c => c.id === selectedCollection); return sel ? collections.filter(c => c.path === sel.path || c.path.startsWith(`${sel.path}/`)).map(c => c.id) : [selectedCollection]; })()
          : undefined,
        styleId: selectedStyle || null,
        formatId: selectedFormat || null,
        featured: featuredOnly,
        publicOnly: false, // Admin can see all images
        origin,
        search: debouncedSearchTerm || undefined
      });

      let filteredImages = imageData;

      // Client-side filtering for rating, animal type, and visibility
      if (ratingFilter && ratingFilter !== 'all') {
        const minRating = parseInt(ratingFilter);
        filteredImages = filteredImages.filter(img => (img.rating || 0) >= minRating);
      }

      if (animalType) {
        filteredImages = filteredImages.filter(img => img.breed_animal_type === animalType);
      }

      // Admin visibility filtering (for customer/partner visibility control)
      if (visibleOnly) {
        filteredImages = filteredImages.filter(img => img.is_public);
      }

      // Additional visibility filter for specific states
      if (visibilityFilter) {
        if (visibilityFilter === 'public') {
          filteredImages = filteredImages.filter(img => img.is_public);
        } else if (visibilityFilter === 'hidden') {
          filteredImages = filteredImages.filter(img => !img.is_public);
        }
        // 'all' shows both public and hidden images (default admin behavior)
      }

      setImages(filteredImages);
      // Version counts for the cards (doesn't hold up the page)
      const ids = filteredImages.map(img => img.id);
      if (ids.length) adminSupabaseService.getVariantCounts(ids).then(r => { if (r.ok) setVariantCounts(r.data.counts); });
    } catch (error) {
      console.error('Error loading images:', error);
    } finally {
      setLoading(false);
    }
  };

  const clearFilters = () => {
    setSearchTerm('');
    setAnimalType('');
    setSelectedBreed('');
    setSelectedTheme('');
    setSelectedCollection('');
    setSelectedStyle('');
    setSelectedFormat('');
    setFeaturedOnly(false);
    setVisibleOnly(false);
    setVisibilityFilter('');
    setRatingFilter('');
    setOrigin('all');
    setPage(1);
  };

  const handleDeleteImage = async (imageId: string, imageName: string) => {
    if (!confirm(`Are you sure you want to delete "${imageName}"? This action cannot be undone.`)) {
      return;
    }

    try {
      const response = await fetch(`/api/images/${imageId}`, {
        method: 'DELETE'
      });

      if (response.ok) {
        // Remove image from local state
        setImages(prev => prev.filter(img => img.id !== imageId));
      } else {
        const error = await response.json();
        alert(`Failed to delete image: ${error.error || 'Unknown error'}`);
      }
    } catch (error) {
      console.error('Error deleting image:', error);
      alert('Failed to delete image. Please try again.');
    }
  };

  const handleToggleFeatured = async (imageId: string, currentFeatured: boolean) => {
    try {
      const response = await fetch(`/api/images/${imageId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_featured: !currentFeatured }),
      });

      if (response.ok) {
        // Update image in local state
        setImages(prev => prev.map(img => 
          img.id === imageId 
            ? { ...img, is_featured: !currentFeatured }
            : img
        ));
      } else {
        const error = await response.json();
        alert(`Failed to update featured status: ${error.error || 'Unknown error'}`);
      }
    } catch (error) {
      console.error('Error updating featured status:', error);
      alert('Failed to update featured status. Please try again.');
    }
  };

  const handleToggleVisibility = async (imageId: string, currentPublic: boolean) => {
    try {
      const response = await fetch(`/api/images/${imageId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_public: !currentPublic }),
      });

      if (response.ok) {
        // Update image in local state
        setImages(prev => prev.map(img => 
          img.id === imageId 
            ? { ...img, is_public: !currentPublic }
            : img
        ));
      } else {
        const error = await response.json();
        alert(`Failed to update visibility: ${error.error || 'Unknown error'}`);
      }
    } catch (error) {
      console.error('Error updating visibility:', error);
      alert('Failed to update visibility. Please try again.');
    }
  };

  const handleCardClick = async (image: ImageCatalogWithDetails) => {
    setSelectedImageForDetail(image);
    setShowDetailModal(true);

    // Load coats for the image's breed
    if (image.breed_id) {
      try {
        const coatsData = await supabaseService.getBreedCoats(image.breed_id);
        setAvailableCoats(coatsData || []);
      } catch (error) {
        console.error('Error loading breed coats:', error);
      }
    }
  };

  const handleFixGelatoUrls = async () => {
    if (!confirm('This will populate missing cloudinary_public_id fields for images. Continue?')) {
      return;
    }

    setFixingGelatoUrls(true);
    setFixResults(null);

    try {
      const response = await fetch('/api/admin/fix-gelato-urls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });

      const result = await response.json();

      if (response.ok) {
        setFixResults(result);

        const stats = result.database_stats;
        const summary = result.summary;

        let message = `Fix Complete!\n\n`;
        message += `Database: ${stats.missing_cloudinary_id} of ${stats.total_images} images missing cloudinary_public_id (${stats.percentage_missing})\n\n`;
        message += `Results: Fixed ${summary.succeeded} of ${summary.total} images\n`;

        if (summary.failed > 0) {
          message += `\n⚠️ ${summary.failed} images could not be fixed (may be Supabase Storage URLs)`;
        }

        alert(message);

        // Reload images to reflect changes
        loadImages();
      } else {
        alert(`Fix failed: ${result.error || 'Unknown error'}`);
      }
    } catch (error) {
      console.error('Error fixing Gelato URLs:', error);
      alert('Failed to run fix. Please try again.');
    } finally {
      setFixingGelatoUrls(false);
    }
  };

  const renderStars = (rating: number) => {
    return (
      <div className="flex items-center">
        {[1, 2, 3, 4, 5].map((star) => (
          <Star
            key={star}
            className={`w-3 h-3 ${
              star <= rating ? 'text-yellow-500 fill-current' : 'text-gray-300'
            }`}
          />
        ))}
      </div>
    );
  };

  // Get filtered breeds based on animal type
  // Collections in tree order (Occasions › Christmas, Sports › NFL › Chiefs…)
  const collectionOptions = (() => {
    const out: typeof collections = [];
    const walk = (pid: string | null) => collections.filter(c => c.parent_id === pid).sort((a, b) => a.sort_order - b.sort_order).forEach(c => { out.push(c); walk(c.id); });
    walk(null);
    // Count includes the collections inside (Sports = all teams' designs)
    return out.map(c => ({ ...c, total: collections.filter(x => x.path === c.path || x.path.startsWith(`${c.path}/`)).reduce((n, x) => n + (x.designs || 0), 0) }));
  })();

  const filteredBreeds = animalType ? breeds.filter(b => b.animal_type === animalType) : breeds;

  if (loading && page === 1) {
    return (
      <div className="min-h-screen bg-gray-50 p-8">
        <div className="flex items-center justify-center h-64">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600"></div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex justify-between items-center mb-6">
          <div>
            <h1 className="text-4xl font-bold text-gray-900 mb-4">
              🖼️ Image Catalog
            </h1>
            <p className="text-lg text-gray-600">
              Manage and review all generated pet portraits
            </p>
          </div>
          <div className="flex gap-3">
            <Link href="/admin/catalog/bulk-upload">
              <Button variant="outline" className="flex items-center gap-2">
                <Upload className="w-4 h-4" />
                Bulk upload
              </Button>
            </Link>
            <Link href="/admin/catalog/upload">
              <Button
                variant="default"
                className="flex items-center gap-2 bg-purple-600 hover:bg-purple-700"
              >
                <Upload className="w-4 h-4" />
                Upload
              </Button>
            </Link>
            <Button
              onClick={handleFixGelatoUrls}
              disabled={fixingGelatoUrls}
              variant="outline"
              className="flex items-center gap-2"
            >
              <Wrench className="w-4 h-4" />
              {fixingGelatoUrls ? 'Fixing...' : 'Fix Gelato URLs'}
            </Button>
          </div>
        </div>

        {/* Fix Results Banner */}
        {fixResults && (
          <Card className="border-green-200 bg-green-50">
            <CardContent className="p-4">
              <div className="flex items-start justify-between">
                <div className="space-y-2">
                  <h3 className="font-semibold text-green-900">Fix Results</h3>

                  {fixResults.database_stats && (
                    <div className="text-sm text-gray-700">
                      <strong>Database:</strong> {fixResults.database_stats.missing_cloudinary_id} of {fixResults.database_stats.total_images} images missing cloudinary_public_id ({fixResults.database_stats.percentage_missing})
                    </div>
                  )}

                  <p className="text-sm text-green-700">
                    ✅ Successfully fixed {fixResults.summary?.succeeded || 0} of {fixResults.summary?.total || 0} images
                  </p>

                  {fixResults.summary?.failed > 0 && (
                    <p className="text-sm text-orange-700">
                      ⚠️ {fixResults.summary.failed} images could not be fixed (may be legacy Supabase Storage URLs)
                    </p>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setFixResults(null)}
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Filters */}
        <Card>
          <CardContent className="p-6">
            <div className="space-y-4">
              {/* Search Bar */}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
                <Input
                  placeholder="Search images, tags, descriptions..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-10"
                />
              </div>

              {/* Filter Row */}
              <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-5 gap-4">
                <select
                  value={animalType}
                  onChange={(e) => setAnimalType(e.target.value as AnimalType | '')}
                  className="block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-purple-500 focus:border-purple-500"
                >
                  <option value="">All Animals</option>
                  <option value="dog">🐕 Dogs</option>
                  <option value="cat">🐱 Cats</option>
                </select>

                <select
                  value={selectedBreed}
                  onChange={(e) => setSelectedBreed(e.target.value)}
                  className="block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-purple-500 focus:border-purple-500"
                >
                  <option value="">All Breeds</option>
                  {filteredBreeds.map(breed => (
                    <option key={breed.id} value={breed.id}>
                      {breed.name}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedTheme}
                  onChange={(e) => setSelectedTheme(e.target.value)}
                  className="block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-purple-500 focus:border-purple-500"
                >
                  <option value="">All Themes</option>
                  {themes.map(theme => (
                    <option key={theme.id} value={theme.id}>
                      {theme.name}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedCollection}
                  onChange={(e) => setSelectedCollection(e.target.value)}
                  aria-label="Collection"
                  className="block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-purple-500 focus:border-purple-500"
                >
                  <option value="">All Collections</option>
                  <option value="none">Not in any collection</option>
                  {collectionOptions.map(c => (
                    <option key={c.id} value={c.id}>
                      {'\u00a0\u00a0'.repeat(c.depth)}{c.name}{c.total ? ` (${c.total})` : ''}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedStyle}
                  onChange={(e) => setSelectedStyle(e.target.value)}
                  className="block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-purple-500 focus:border-purple-500"
                >
                  <option value="">All Styles</option>
                  {styles.map(style => (
                    <option key={style.id} value={style.id}>
                      {style.name}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedFormat}
                  onChange={(e) => setSelectedFormat(e.target.value)}
                  className="block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-purple-500 focus:border-purple-500"
                >
                  <option value="">All Formats</option>
                  {formats.map(format => (
                    <option key={format.id} value={format.id}>
                      {format.name}
                    </option>
                  ))}
                </select>

                <select
                  value={origin}
                  onChange={(e) => setOrigin(e.target.value as 'all' | 'uploads' | 'versions')}
                  aria-label="Uploads or variations"
                  className="block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-purple-500 focus:border-purple-500"
                >
                  <option value="all">Uploads and variations</option>
                  <option value="uploads">Uploads only</option>
                  <option value="versions">Variations only</option>
                </select>

                <select
                  value={visibilityFilter}
                  onChange={(e) => setVisibilityFilter(e.target.value)}
                  className="block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-purple-500 focus:border-purple-500"
                >
                  <option value="">All Images</option>
                  <option value="public">👁️ Public Only</option>
                  <option value="hidden">👁️‍🗨️ Hidden Only</option>
                </select>

                <select
                  value={ratingFilter}
                  onChange={(e) => setRatingFilter(e.target.value)}
                  className="block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-purple-500 focus:border-purple-500"
                >
                  <option value="">All Ratings</option>
                  <option value="5">5 Stars</option>
                  <option value="4">4+ Stars</option>
                  <option value="3">3+ Stars</option>
                  <option value="2">2+ Stars</option>
                  <option value="1">1+ Star</option>
                </select>

                <div className="flex flex-col space-y-2">
                  <div className="flex items-center space-x-2">
                    <input
                      type="checkbox"
                      id="featured"
                      checked={featuredOnly}
                      onChange={(e) => setFeaturedOnly(e.target.checked)}
                      className="rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                    />
                    <label htmlFor="featured" className="text-sm text-gray-700">
                      Featured only
                    </label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <input
                      type="checkbox"
                      id="visible"
                      checked={visibleOnly}
                      onChange={(e) => setVisibleOnly(e.target.checked)}
                      className="rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                    />
                    <label htmlFor="visible" className="text-sm text-gray-700">
                      Visible only
                    </label>
                  </div>
                </div>
              </div>

              {/* Filter Actions */}
              <div className="flex justify-between items-center">
                <Button variant="outline" onClick={clearFilters} size="sm">
                  <Filter className="w-4 h-4 mr-2" />
                  Clear Filters
                </Button>
                <p className="text-sm text-gray-600">
                  Showing {images.length} images
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Images Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {images.map((image) => (
            <Card key={image.id} className="group hover:shadow-lg transition-shadow overflow-hidden cursor-pointer" onClick={() => handleCardClick(image)}>
              {/* Image */}
              <div className="relative overflow-hidden bg-gray-100 rounded-t-lg" style={{ aspectRatio: image.format_aspect_ratio || '1:1' }}>
                <CatalogImage
                  imageId={image.id}
                  version={image.cloudinary_public_id}
                  alt={image.description || 'Generated image'}
                  className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                />
                {image.rating && image.rating > 0 && (
                  <div className="absolute top-2 left-2 bg-black bg-opacity-50 text-white px-2 py-1 rounded text-xs">
                    {renderStars(image.rating)}
                  </div>
                )}
                {/* Versions: how many were made from this design, or that this is one */}
                {(() => {
                  const c = variantCounts[image.id];
                  const total = (c?.variations ?? 0) + (c?.teams ?? 0);
                  if (total > 0) {
                    const parts = [c!.variations ? `${c!.variations} variation${c!.variations === 1 ? '' : 's'}` : null, c!.teams ? `${c!.teams} team version${c!.teams === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ');
                    return (
                      <button type="button" onClick={(e) => { e.stopPropagation(); openVariants(image); }} title={`${parts}: click to see them`}
                        className="absolute bottom-2 left-2 rounded-full bg-purple-600 px-2 py-0.5 text-xs font-semibold text-white shadow hover:bg-purple-700">
                        {total} variant{total === 1 ? '' : 's'}
                      </button>
                    );
                  }
                  if ((image as any).variation_of) return <span className="absolute bottom-2 left-2 rounded-full bg-white/90 px-2 py-0.5 text-xs font-medium text-purple-800 shadow" title="Made from another design">Variation</span>;
                  return null;
                })()}
                
                {/* Admin control icons */}
                <div className="absolute top-2 right-2 flex flex-col space-y-1">
                  {/* Visibility toggle - always visible in selected state (public = green, hidden = gray) */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleVisibility(image.id, image.is_public);
                    }}
                    className={`p-1 rounded-full shadow-md transition-opacity ${
                      image.is_public 
                        ? 'bg-green-500 text-white opacity-100' 
                        : 'bg-gray-600 text-white opacity-100'
                    } hover:scale-110`}
                    title={image.is_public ? 'Hide from public' : 'Make public'}
                  >
                    {image.is_public ? (
                      <Eye className="w-3 h-3" />
                    ) : (
                      <EyeOff className="w-3 h-3" />
                    )}
                  </button>
                  
                  {/* Featured toggle - always visible if featured, appears on hover if not */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleFeatured(image.id, image.is_featured);
                    }}
                    className={`p-1 rounded-full shadow-md transition-opacity ${
                      image.is_featured 
                        ? 'bg-yellow-500 text-white opacity-100' 
                        : 'bg-white text-gray-600 opacity-0 group-hover:opacity-100 hover:bg-yellow-50'
                    }`}
                    title={image.is_featured ? 'Remove from featured' : 'Add to featured'}
                  >
                    <Star className={`w-3 h-3 ${image.is_featured ? 'fill-current' : ''}`} />
                  </button>
                  
                  {/* Delete button - appears on hover */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteImage(image.id, image.original_filename);
                    }}
                    className="bg-red-500 text-white p-1 rounded-full opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-600 shadow-md"
                    title="Delete image"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <CardContent className="p-4 space-y-3">
                {/* Metadata Tags - Visual only */}
                <div className="flex flex-wrap gap-1">
                  {image.breed_name && (
                    <Badge variant="outline" className="text-xs">
                      {image.breed_animal_type === 'cat' ? '🐱' : '🐕'} {image.breed_name}
                    </Badge>
                  )}
                  {image.theme_name && (
                    <Badge variant="outline" className="text-xs">
                      🎨 {image.theme_name}
                    </Badge>
                  )}
                  {image.style_name && (
                    <Badge variant="outline" className="text-xs">
                      ✨ {image.style_name}
                    </Badge>
                  )}
                  {image.coat_name && (
                    <Badge variant="outline" className="text-xs flex items-center space-x-1">
                      <div 
                        className="w-2 h-2 rounded-full border border-gray-300"
                        style={{ backgroundColor: image.coat_hex_color }}
                      />
                      <span>{image.coat_name}</span>
                    </Badge>
                  )}
                </div>

                {/* Description - First line only */}
                {image.description && (
                  <p className="text-sm text-gray-900 font-medium truncate">
                    {extractDescriptionTitle(image.description)}
                  </p>
                )}

                {/* Date and AI Model */}
                <div className="flex items-center justify-between text-xs text-gray-500">
                  <div className="flex items-center space-x-1">
                    <Calendar className="w-3 h-3" />
                    <span>{new Date(image.created_at).toLocaleDateString()}</span>
                  </div>
                  {image.ai_model && (
                    <Badge variant="outline" className="text-xs">
                      {image.ai_model}
                    </Badge>
                  )}
                </div>

                {/* Full-resolution original, for checking detail */}
                {fullSizeUrl(image) && (
                  <a
                    href={fullSizeUrl(image)!}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-1 text-xs text-purple-700 hover:underline"
                    title="Open the full-resolution original in a new tab"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Full size{(image as any).width ? ` · ${(image as any).width}×${(image as any).height}` : ''}
                  </a>
                )}

                {/* Generate Variants Button - only show for images with prompts */}
                {image.prompt_text && (
                  <div className="pt-3 border-t">
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedImageForVariation(image);
                        setShowVariationModal(true);
                      }}
                    >
                      <Wand2 className="w-4 h-4 mr-2" />
                      Generate Variants
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Empty State */}
        {images.length === 0 && !loading && (
          <div className="text-center py-12">
            <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <Search className="w-8 h-8 text-gray-400" />
            </div>
            <h3 className="text-lg font-medium text-gray-900 mb-2">No images found</h3>
            <p className="text-gray-600 mb-4">Try adjusting your search or filter criteria</p>
            <Button onClick={clearFilters} variant="outline">
              Clear all filters
            </Button>
          </div>
        )}

        {/* Pagination Controls */}
        {images.length > 0 && (
          <div className="flex justify-between items-center pt-6 border-t bg-white p-4 rounded-lg">
            <div className="flex items-center space-x-4">
              <span className="text-sm text-gray-600">
                Page {page} • {images.length} images
              </span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="text-sm border border-gray-300 rounded px-3 py-1"
              >
                <option value={10}>10 per page</option>
                <option value={20}>20 per page</option>
                <option value={50}>50 per page</option>
                <option value={100}>100 per page</option>
                <option value={1000}>Load All</option>
              </select>
            </div>
            
            <div className="flex items-center space-x-2">
              <Button
                onClick={() => setPage(Math.max(1, page - 1))}
                disabled={page === 1 || loading}
                variant="outline"
                size="sm"
              >
                ← Previous
              </Button>
              
              <Button
                onClick={() => setPage(page + 1)}
                disabled={loading || images.length < pageSize}
                variant="outline"
                size="sm"
              >
                Next →
              </Button>
            </div>
          </div>
        )}

        {/* Variants of a design (from its variant count) */}
        <Dialog open={!!variantsOf} onOpenChange={(o) => { if (!o) setVariantsOf(null); }}>
          <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Variants of {variantsOf ? extractDescriptionTitle(variantsOf.description || '') || 'this design' : ''}</DialogTitle>
            </DialogHeader>
            {variantsError && <p role="alert" className="text-sm text-red-700">{variantsError}</p>}
            {!variants && !variantsError && <p className="text-sm text-gray-500">Loading…</p>}
            {variants && variants.length === 0 && <p className="text-sm text-gray-500">No variants yet.</p>}
            {variants && variants.length > 0 && (
              <>
                <p className="text-sm text-gray-600">
                  {variants.filter(v => v.kind === 'variation').length} variations{variants.some(v => v.kind === 'team') ? ` · ${variants.filter(v => v.kind === 'team').length} team versions` : ''}. Click one to open it.
                </p>
                <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
                  {variants.map(v => (
                    <li key={v.id}>
                      <button type="button" onClick={() => openVariant(v.id)} className="group block w-full text-left" title={v.title}>
                        <div className="relative overflow-hidden rounded bg-gray-100" style={{ aspectRatio: '4 / 5' }}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {v.thumb && <img src={v.thumb} alt={v.label} className="h-full w-full object-cover transition-transform group-hover:scale-105" loading="lazy" />}
                          {v.hidden && <span className="absolute left-1 top-1 rounded bg-gray-700/80 px-1 text-[10px] text-white">Hidden</span>}
                          {v.kind === 'team' && <span className="absolute right-1 top-1 rounded bg-purple-600 px-1 text-[10px] text-white">Team</span>}
                        </div>
                        <p className="mt-1 truncate text-xs text-gray-800">{v.label}</p>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </DialogContent>
        </Dialog>

        {/* Detailed View Modal */}
        <ImageDetailModal 
          image={selectedImageForDetail}
          isOpen={showDetailModal}
          onClose={() => {
            setShowDetailModal(false);
            setSelectedImageForDetail(null);
          }}
          onUpdate={(updatedImage) => {
            setImages(prev => prev.map(img => 
              img.id === updatedImage.id ? updatedImage : img
            ));
          }}
          breeds={breeds}
          outfits={outfits}
          formats={formats}
          availableCoats={availableCoats}
          onGenerateVariations={(img) => {
            setShowDetailModal(false);
            setSelectedImageForDetail(null);
            setSelectedImageForVariation(img);
            setShowVariationModal(true);
          }}
        />

        {/* Image Variant Generation Modal */}
        <ImageVariantGenerationModal
          image={selectedImageForVariation}
          isOpen={showVariationModal}
          onClose={() => {
            setShowVariationModal(false);
            setSelectedImageForVariation(null);
          }}
          onVariationsGenerated={() => {
            // Refresh the images list to show new variations
            loadImages();
          }}
        />
      </div>
    </div>
  );
}

/** The full-resolution original: image_variants.original (public_url is the mid-size card image) */
function fullSizeUrl(image: any): string | null {
  return image?.image_variants?.original?.url || image?.cloudinary_secure_url || image?.public_url || null;
}

// Image Detail Modal Component
function ImageDetailModal({ 
  image, 
  isOpen, 
  onClose, 
  onUpdate,
  breeds,
  outfits,
  formats,
  availableCoats,
  onGenerateVariations
}: {
  image: ImageCatalogWithDetails | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdate: (image: ImageCatalogWithDetails) => void;
  breeds: Breed[];
  outfits: Outfit[];
  formats: Format[];
  availableCoats: BreedCoatDetail[];
  onGenerateVariations?: (image: ImageCatalogWithDetails) => void;
}) {
  const [editedDescription, setEditedDescription] = useState('');
  const [editedTags, setEditedTags] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [picVersion, setPicVersion] = useState(0);   // bumped when the words are redrawn

  useEffect(() => {
    if (image) {
      setEditedDescription(image.description || '');
      setEditedTags((image.tags || []).join(', '));
      setIsEditing(false);
    }
  }, [image]);

  if (!image) return null;

  const handleSave = async () => {
    if (!image) return;
    
    setIsSaving(true);
    try {
      const tagsArray = editedTags.split(',').map(tag => tag.trim()).filter(tag => tag);
      
      const response = await fetch(`/api/images/${image.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: editedDescription,
          tags: tagsArray
        })
      });

      if (response.ok) {
        const updatedImage = await response.json();
        onUpdate(updatedImage);
        setIsEditing(false);
      } else {
        const error = await response.json();
        alert(`Failed to update image: ${error.error || 'Unknown error'}`);
      }
    } catch (error) {
      console.error('Error updating image:', error);
      alert('Failed to update image. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const copyPromptToClipboard = () => {
    if (image?.prompt_text) {
      navigator.clipboard.writeText(image.prompt_text);
      alert('Prompt copied to clipboard!');
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between">
            <span>Image Details</span>
            <Button variant="ghost" size="sm" onClick={onClose}>
              <X className="w-4 h-4" />
            </Button>
          </DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left side - Image */}
          <div className="space-y-4">
            <div className="overflow-hidden rounded-lg bg-gray-100" style={{ aspectRatio: image.format_aspect_ratio || '1:1' }}>
              <CatalogImage
                imageId={image.id}
                version={`${image.cloudinary_public_id ?? ''}${picVersion}`}
                alt={image.description || 'Generated image'}
                className="w-full h-full object-contain"
              />
            </div>
            
            {/* Metadata */}
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                {image.breed_name && (
                  <Badge variant="outline">
                    {image.breed_animal_type === 'cat' ? '🐱' : '🐕'} {image.breed_name}
                  </Badge>
                )}
                {image.theme_name && (
                  <Badge variant="outline">🎨 {image.theme_name}</Badge>
                )}
                {image.style_name && (
                  <Badge variant="outline">✨ {image.style_name}</Badge>
                )}
                {image.coat_name && (
                  <Badge variant="outline" className="flex items-center space-x-1">
                    <div 
                      className="w-2 h-2 rounded-full border border-gray-300"
                      style={{ backgroundColor: image.coat_hex_color }}
                    />
                    <span>{image.coat_name}</span>
                  </Badge>
                )}
              </div>
            </div>
          </div>

          {/* Right side - Details */}
          <div className="space-y-4">
            {/* Status Indicators */}
            <div className="flex gap-2">
              <Badge variant={image.is_featured ? 'default' : 'outline'}>
                <Star className={`w-3 h-3 mr-1 ${image.is_featured ? 'fill-current' : ''}`} />
                {image.is_featured ? 'Featured' : 'Not Featured'}
              </Badge>
              <Badge variant={image.is_public ? 'default' : 'secondary'}>
                {image.is_public ? (
                  <>
                    <Eye className="w-3 h-3 mr-1" />
                    Public
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3 h-3 mr-1" />
                    Hidden
                  </>
                )}
              </Badge>
            </div>

            {/* Description */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-medium">Description</label>
                {!isEditing ? (
                  <Button size="sm" variant="outline" onClick={() => setIsEditing(true)}>
                    Edit
                  </Button>
                ) : (
                  <div className="space-x-2">
                    <Button size="sm" variant="outline" onClick={() => {
                      setEditedDescription(image.description || '');
                      setEditedTags((image.tags || []).join(', '));
                      setIsEditing(false);
                    }}>
                      Cancel
                    </Button>
                    <Button size="sm" onClick={handleSave} disabled={isSaving}>
                      {isSaving ? 'Saving...' : 'Save'}
                    </Button>
                  </div>
                )}
              </div>
              {isEditing ? (
                <Textarea
                  value={editedDescription}
                  onChange={(e) => setEditedDescription(e.target.value)}
                  rows={4}
                  placeholder="Enter image description..."
                />
              ) : (
                <p className="text-sm bg-gray-50 p-3 rounded border min-h-[100px]">
                  {image.description || 'No description'}
                </p>
              )}
            </div>

            {/* Tags */}
            <div>
              <label className="text-sm font-medium block mb-2">Tags</label>
              {isEditing ? (
                <Input
                  value={editedTags}
                  onChange={(e) => setEditedTags(e.target.value)}
                  placeholder="Enter tags separated by commas"
                />
              ) : (
                <div className="flex flex-wrap gap-1">
                  {(image.tags && image.tags.length > 0) ? (
                    image.tags.map((tag) => (
                      <Badge key={tag} variant="secondary">
                        #{tag}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-sm text-gray-500">No tags</span>
                  )}
                </div>
              )}
            </div>

            {/* Prompt */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-medium">AI Prompt</label>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={copyPromptToClipboard}
                  className="p-1 h-auto"
                >
                  <Copy className="w-3 h-3" />
                </Button>
              </div>
              <div className="bg-gray-50 p-3 rounded font-mono text-xs text-gray-600 max-h-32 overflow-y-auto">
                {image.prompt_text}
              </div>
            </div>

            {/* Generate Variations: same preview-and-approve flow as the card button */}
            {image.prompt_text && onGenerateVariations && (
              <div className="pt-4 border-t">
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => onGenerateVariations(image)}
                >
                  <Wand2 className="w-4 h-4 mr-2" />
                  Generate Variations
                </Button>
              </div>
            )}

            {/* Words on the picture: pet's name or breed drawn on */}
            <PictureWordsPanel imageId={image.id} onChanged={() => setPicVersion(Date.now())} />

            {/* Caption plate: Pawsonality type and tagline (zodiac and tarot designs use the frame) */}
            <CaptionPanel imageId={image.id} onChanged={() => setPicVersion(Date.now())} />

            {/* Framed card: Zodiac sign / tarot card */}
            <FramePanel imageId={image.id} onChanged={() => setPicVersion(Date.now())} />

            {/* Print crop: where Small, Medium and Large are cut from the picture */}
            <PrintCropPanel imageId={image.id} />

            {/* Sticker QR code */}
            <ImageQrPanel imageId={image.id} />

            {/* Metadata */}
            <div className="grid grid-cols-2 gap-4 pt-4 border-t">
              <div>
                <label className="text-xs font-medium text-gray-500">Created</label>
                <p className="text-sm">{new Date(image.created_at).toLocaleString()}</p>
              </div>
              {image.ai_model && (
                <div>
                  <label className="text-xs font-medium text-gray-500">AI Model</label>
                  <p className="text-sm">{image.ai_model}</p>
                </div>
              )}
              {image.rating && (
                <div>
                  <label className="text-xs font-medium text-gray-500">Rating</label>
                  <div className="flex">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className={`w-4 h-4 ${
                          star <= image.rating! ? 'text-yellow-500 fill-current' : 'text-gray-300'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}